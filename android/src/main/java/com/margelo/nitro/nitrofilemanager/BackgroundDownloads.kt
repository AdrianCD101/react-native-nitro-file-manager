package com.margelo.nitro.nitrofilemanager

import android.util.Log
import androidx.annotation.RequiresApi
import android.os.Build
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/**
 * Background downloads (ADR-0032): one stored record per download until its outcome reaches JS,
 * a user-initiated data transfer job that runs it, and the promises waiting on it in this
 * process. The lock guards the records and the live downloads; promises settle and callbacks run
 * outside it. Nothing here runs on the JS thread except the cheap start of each request.
 *
 * A record is written before its job is scheduled, and deleted, with any partial file, before
 * the promises it settles are told. A download ends once: an execution of a download that ended,
 * as by a cancel that raced its start, touches neither the record nor the partial file of a later
 * start under the same id.
 */
internal object BackgroundDownloads {
  private const val HOOK_TIMEOUT_MS = 30_000L

  private val lock = Any()
  private val live = HashMap<String, BackgroundDownload>()

  /** Record work and settlements. Process lifetime: a React reload must not cancel them. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  // Requests

  /** The app uses `Network`: forget promises of an ended runtime, and give lost jobs back to active records. */
  fun wake() {
    if (!BackgroundDownloadSupport.hasJobs) return
    scope.launch {
      try {
        synchronized(lock) { live.values.forEach { download -> download.waiters.removeAll { !it.isAlive } } }
        scheduleLostJobs()
      } catch (error: Throwable) {
        Log.w("NitroFileManager", "Background download wake failed", error)
      }
    }
  }

  /** Stores [draft]'s record, then schedules its job. The holds are claimed now, on the calling thread. */
  fun start(
    draft: StoredBackgroundDownload,
    operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<HybridFileSpec> {
    val promise = Promise<HybridFileSpec>()
    val waiter = BackgroundDownloadWaiter(promise, operation, onProgress)
    val holds = TransferHolds.forBackgroundDownload()
    scope.launch {
      try {
        operation.begin()
        requireFreeDestination(draft)
        val record = register(draft, waiter, holds)
        watchCancel(record.id, operation)
      } catch (error: Throwable) {
        holds.close()
        promise.reject(FileSystemException.convert(error))
      }
    }
    return promise
  }

  /** One record per download whose outcome has not reached JS; none on a device without support. */
  fun pending(): Promise<Array<BackgroundDownloadRecord>> = Promise.async(scope) {
    try {
      if (BackgroundDownloadSupport.isSupported) records() else emptyArray<BackgroundDownloadRecord>()
    } catch (error: Throwable) {
      throw FileSystemException.convert(error)
    }
  }

  /** Settles with a stored outcome at once, or waits on an active download. */
  fun attach(
    id: String,
    operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<HybridFileSpec> {
    val promise = Promise<HybridFileSpec>()
    val waiter = BackgroundDownloadWaiter(promise, operation, onProgress)
    scope.launch {
      try {
        val outcome = join(id, waiter)
        if (outcome != null) {
          deliver(outcome, waiter)
        } else {
          // An operation that is already cancelled cancels the download here, at once.
          watchCancel(id, operation)
          scheduleLostJobs()
        }
      } catch (error: Throwable) {
        promise.reject(FileSystemException.convert(error))
      }
    }
    return promise
  }

  private fun records(): Array<BackgroundDownloadRecord> {
    scheduleLostJobs()
    return synchronized(lock) { BackgroundDownloadStore.all() }.map { it.toRecord() }.toTypedArray()
  }

  /** Destination problems that need no reply reject before a record exists, as `download` rejects them. */
  private fun requireFreeDestination(draft: StoredBackgroundDownload) {
    val destination = draft.destination()
    if (draft.destinationIsDirectory) {
      destination.directoryMetadata()
        ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The destination folder does not exist")
      return
    }
    DownloadConflicts.checkFolder(destination)
    DownloadConflicts.check(destination, draft.overwrite)
  }

  /** Claims the id, stores the record, then schedules the job. A refused job leaves no record. */
  private fun register(
    draft: StoredBackgroundDownload,
    waiter: BackgroundDownloadWaiter,
    holds: TransferHolds,
  ): StoredBackgroundDownload = synchronized(lock) {
    if (live.containsKey(draft.id) || BackgroundDownloadStore.load(draft.id) != null) {
      throw FileSystemException(
        FileSystemErrorCode.ALREADY_EXISTS,
        "A background download with the id '${draft.id}' still has a record; attach to it first",
      )
    }
    val nextJobId = (BackgroundDownloadStore.all().maxOfOrNull { it.jobId } ?: 0) + 1
    val record = draft.copy(jobId = nextJobId)
    BackgroundDownloadStore.save(record)
    val download = BackgroundDownload(record.id, record.jobId, holds)
    download.waiters.add(waiter)
    live[record.id] = download
    try {
      if (!scheduleJob(record)) throw refusedJob()
    } catch (error: Throwable) {
      live.remove(record.id)
      BackgroundDownloadStore.delete(record.id)
      throw error
    }
    return@synchronized record
  }

  /** Takes a stored outcome out of the store and returns it, or adds [waiter] to an active download and returns null. */
  private fun join(id: String, waiter: BackgroundDownloadWaiter): StoredBackgroundDownload? = synchronized(lock) {
    val record = (if (BackgroundDownloadSupport.isSupported) BackgroundDownloadStore.load(id) else null)
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background download has the id '$id'")
    if (record.state != BackgroundDownloadState.ACTIVE) {
      BackgroundDownloadStore.delete(id)
      return@synchronized record
    }
    val download = live.getOrPut(id) { BackgroundDownload(id, record.jobId, TransferHolds.none()) }
    download.waiters.add(waiter)
    return@synchronized null
  }

  /** Hands a stored outcome to the one promise that took it. */
  private fun deliver(record: StoredBackgroundDownload, waiter: BackgroundDownloadWaiter) {
    val uri = record.resultUri
    if (record.state == BackgroundDownloadState.COMPLETED && uri != null) {
      waiter.promise.resolve(HybridFile(UnifiedFileResolver.resolve(uri)))
      return
    }
    record.httpStatus?.let(waiter.operation::recordStatus)
    waiter.promise.reject(record.storedError())
  }

  // Cancel

  /** Forwards one promise's cancel to the download. Runs at once for an operation already cancelled. */
  private fun watchCancel(id: String, operation: HybridTransferOperation) {
    operation.onCancel { scope.launch { endEarly(id, byNotification = false) } }
  }

  /** The user pressed Cancel on the notification. */
  fun cancelFromNotification(id: String) {
    scope.launch { endEarly(id, byNotification = true) }
  }

  /**
   * The download's arbiter decides: a download that already finished stays finished (ADR-0001).
   * A running job sees the cancel, cleans up and settles; an idle download is ended here.
   */
  private fun endEarly(id: String, byNotification: Boolean) {
    val idle = synchronized(lock) {
      val download = live[id] ?: return
      if (!download.arbiter.cancelIfActive()) return
      download.cancelledByNotification = byNotification
      if (download.run != null) return
      download
    }
    try {
      cancelJob(idle.jobId)
      cancelled(idle)
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Background download cancel failed", error)
    }
  }

  // The job's side

  /** Starts the execution of [job], after an earlier execution of the same download has ended. */
  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  fun runJob(job: BackgroundDownloadJob) {
    NetworkHttpClient.scope.launch {
      val run = try {
        synchronized(lock) { live[job.downloadId]?.run }?.finished?.await()
        claimRun(job)
      } catch (error: Throwable) {
        Log.w("NitroFileManager", "Background download job could not start", error)
        null
      }
      if (run == null) job.finish(reschedule = false) else run.execute()
    }
  }

  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  private fun claimRun(job: BackgroundDownloadJob): BackgroundDownloadRun? = synchronized(lock) {
    val record = BackgroundDownloadStore.load(job.downloadId)?.takeIf { it.state == BackgroundDownloadState.ACTIVE }
      ?: return@synchronized null
    val download = live.getOrPut(record.id) { BackgroundDownload(record.id, record.jobId, TransferHolds.none()) }
    if (download.run != null) return@synchronized null
    val run = BackgroundDownloadRun(download, job)
    download.run = run
    return@synchronized run
  }

  fun runEnded(download: BackgroundDownload, run: BackgroundDownloadRun) {
    synchronized(lock) { if (download.run === run) download.run = null }
  }

  /** The record of [download] while it is still active. */
  fun activeRecord(download: BackgroundDownload): StoredBackgroundDownload? =
    synchronized(lock) { recordOf(download) }?.takeIf { it.state == BackgroundDownloadState.ACTIVE }

  /** Stores where the body goes and which reply it comes from, so a later process can continue it. */
  fun checkpoint(download: BackgroundDownload, placed: DownloadResumeData) {
    val encoded = placed.encoded()
    synchronized(lock) {
      val record = recordOf(download) ?: return
      if (record.state == BackgroundDownloadState.ACTIVE && record.resume != encoded) {
        BackgroundDownloadStore.save(record.copy(resume = encoded))
      }
    }
  }

  /** The partial file's length, or 0 while there is none: the mark an attempt's progress is judged against. */
  fun partialLength(download: BackgroundDownload): Long {
    val data = synchronized(lock) { recordOf(download) }?.resumeData() ?: return 0
    return partialFile(data).fileMetadata()?.size ?: 0
  }

  /**
   * The record of [download] while it is the live download of its id; null once it has ended, also
   * when a later start took the id. Lock held.
   */
  private fun recordOf(download: BackgroundDownload): StoredBackgroundDownload? =
    if (live[download.id] === download) BackgroundDownloadStore.load(download.id) else null

  /** Progress reaches every promise waiting in a live runtime. */
  fun broadcast(download: BackgroundDownload, progress: ByteProgress) {
    val listeners = synchronized(lock) { download.waiters.filter { it.isAlive }.mapNotNull { it.onProgress } }
    listeners.forEach { it(progress) }
  }

  // Outcomes

  fun completed(download: BackgroundDownload, uri: String) {
    val waiters = settle(download) { it.copy(state = BackgroundDownloadState.COMPLETED, resultUri = uri, resume = null) }
    waiters.forEach { it.promise.resolve(HybridFile(UnifiedFileResolver.resolve(uri))) }
  }

  /**
   * A failure keeps no partial data, with one exception from `download`: a file that was complete
   * when its install failed past the point of no return is never deleted, and the error names it.
   */
  fun failed(download: BackgroundDownload, error: FileSystemException, keepsCompletedFile: Boolean) {
    val status = download.arbiter.httpStatus?.toInt()
    val failure = if (keepsCompletedFile) error else discardingPartial(download, error)
    val waiters = settle(download) {
      it.copy(
        state = BackgroundDownloadState.FAILED,
        errorCode = failure.code.rawValue,
        errorMessage = failure.detail,
        httpStatus = status,
        resume = null,
      )
    }
    for (waiter in waiters) {
      status?.let(waiter.operation::recordStatus)
      waiter.promise.reject(failure)
    }
  }

  /**
   * A caller's cancel removes the record whoever waits. The notification's Cancel is kept as the
   * outcome when no JS waits, so a later attach rejects `cancelled`.
   */
  fun cancelled(download: BackgroundDownload) {
    // Read under the lock. The job can see a cancel as soon as endEarly makes it, and endEarly
    // records whose cancel it was inside the same locked section.
    val byNotification = synchronized(lock) { download.cancelledByNotification }
    val cancelled = FileSystemException(FileSystemErrorCode.CANCELLED, "Transfer was cancelled")
    val failure = discardingPartial(download, cancelled)
    val waiters = settle(download, keepsOutcome = byNotification) {
      it.copy(
        state = BackgroundDownloadState.FAILED,
        errorCode = failure.code.rawValue,
        errorMessage = failure.detail,
        resume = null,
      )
    }
    waiters.forEach { it.promise.reject(failure) }
  }

  /**
   * Ends [download] once and returns the promises to tell; a download that already ended, or that
   * a later start under the same id replaced, is left alone and tells no one. With JS waiting the
   * record is deleted, and the id is free before any promise settles. With none, [outcome] is
   * stored when [keepsOutcome].
   */
  private fun settle(
    download: BackgroundDownload,
    keepsOutcome: Boolean = true,
    outcome: (StoredBackgroundDownload) -> StoredBackgroundDownload,
  ): List<BackgroundDownloadWaiter> {
    val waiting = synchronized(lock) {
      if (live[download.id] !== download) return@synchronized null
      live.remove(download.id)
      val alive = download.waiters.filter { it.isAlive }
      val record = BackgroundDownloadStore.load(download.id)
      if (alive.isEmpty() && keepsOutcome && record != null) {
        storeOutcome(outcome(record))
      } else {
        BackgroundDownloadStore.delete(download.id)
      }
      alive
    }
    download.holds.close()
    download.ended.complete(Unit)
    return waiting.orEmpty()
  }

  /**
   * Stores an ended download's outcome. One that cannot be stored, as on a full disk, is dropped
   * with its record: an active record left behind would be downloaded again, and the download
   * itself did not fail.
   */
  private fun storeOutcome(record: StoredBackgroundDownload) {
    try {
      BackgroundDownloadStore.save(record)
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Cannot store a background download's outcome; its record is dropped", error)
      BackgroundDownloadStore.delete(record.id)
    }
  }

  /**
   * Deletes the partial file of [download] while it is the live download of its id, and returns
   * [error], with a cleanup failure appended to it. A later start's partial file is never touched.
   */
  private fun discardingPartial(download: BackgroundDownload, error: FileSystemException): FileSystemException {
    val record = synchronized(lock) { recordOf(download) } ?: return error
    try {
      discardPartial(record)
      return error
    } catch (cleanup: Throwable) {
      return error.appendingCleanupFailure(cleanup, "partial file cleanup failed")
    }
  }

  private fun discardPartial(record: StoredBackgroundDownload) {
    val data = record.resumeData() ?: return
    partialFile(data).removeFile(idempotent = true)
  }

  private fun partialFile(data: DownloadResumeData): UnifiedFile =
    UnifiedFileResolver.resolve(data.folderUri, isDirectory = true).child(data.partialName, isDirectory = false)

  // Jobs

  /**
   * An active record with no job gets one again when the foreground app uses `Network`: the
   * system schedules these jobs only for a visible app, and loses them at a reboot or a stop
   * from the Task Manager. Checked and scheduled under the lock, so a start never races it.
   */
  private fun scheduleLostJobs() {
    if (!BackgroundDownloadSupport.isSupported || !AppForeground.isForeground) return
    synchronized(lock) {
      for (record in BackgroundDownloadStore.all()) {
        val idle = record.state == BackgroundDownloadState.ACTIVE && live[record.id]?.run == null
        if (idle && !jobScheduled(record.jobId)) scheduleJob(record)
      }
    }
  }

  private fun scheduleJob(record: StoredBackgroundDownload): Boolean =
    BackgroundDownloadSupport.hasJobs && BackgroundDownloadJobs.schedule(record)

  /** Why the system refused a job that [scheduleJob] could not schedule. */
  private fun refusedJob(): FileSystemException =
    if (BackgroundDownloadSupport.hasJobs) {
      BackgroundDownloadJobs.refusal()
    } else {
      FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background downloads need Android 14 (API 34) or later")
    }

  private fun jobScheduled(jobId: Int): Boolean =
    BackgroundDownloadSupport.hasJobs && BackgroundDownloadJobs.isScheduled(jobId)

  private fun cancelJob(jobId: Int) {
    if (BackgroundDownloadSupport.hasJobs) BackgroundDownloadJobs.cancel(jobId)
  }

  // Test seams

  /** Drops every promise waiting on [id] unsettled, as a JS reload does. */
  fun detachWaiters(id: String) {
    synchronized(lock) { requireLive(id).waiters.clear() }
  }

  /** Ends the job of [id] the way a stop from outside does, and returns once its execution has stopped. */
  suspend fun dropTransfer(id: String) {
    val download = synchronized(lock) { requireLive(id) }
    val run = synchronized(lock) { download.run }
    run?.stopFromOutside()
    cancelJob(download.jobId)
    run?.finished?.await()
  }

  /** The notification id of the running download [id], so the test hooks can read what it shows. */
  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  fun runningNotificationId(id: String): Int {
    val download = synchronized(lock) { live[id]?.takeIf { it.run != null } }
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background download with the id '$id' is running")
    return BackgroundDownloadNotification.id(download.jobId)
  }

  /** Sends the notification's Cancel broadcast for [id], and returns once the download has ended. */
  suspend fun pressCancel(id: String) {
    val download = synchronized(lock) { live[id]?.takeIf { it.run != null } }
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background download with the id '$id' is running")
    if (BackgroundDownloadSupport.hasJobs) {
      val context = ApplicationContext.application()
      context.sendBroadcast(BackgroundDownloadNotification.cancelIntent(context, id))
    }
    withTimeout(HOOK_TIMEOUT_MS) { download.ended.await() }
  }

  /** Cancels everything, deletes every record and partial file, and ends the test overrides. */
  suspend fun reset() {
    BackgroundDownloadSeams.reset()
    FirstStepHoldSeam.backgroundChunk.release()
    FirstStepHoldSeam.backgroundSettle.release()
    val downloads = synchronized(lock) { live.values.toList().onEach { it.waiters.clear() } }
    for (download in downloads) {
      val run = synchronized(lock) { download.run }
      endEarly(download.id, byNotification = false)
      run?.let { withTimeout(HOOK_TIMEOUT_MS) { it.finished.await() } }
    }
    for (record in synchronized(lock) { BackgroundDownloadStore.all() }) {
      cancelJob(record.jobId)
      if (record.state == BackgroundDownloadState.ACTIVE) discardPartial(record)
      synchronized(lock) {
        BackgroundDownloadStore.delete(record.id)
        live.remove(record.id)
      }
    }
  }

  private fun requireLive(id: String): BackgroundDownload = live[id]
    ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background download with the id '$id' is active")
}
