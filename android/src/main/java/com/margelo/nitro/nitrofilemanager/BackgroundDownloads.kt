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
 * Background downloads (ADR-0032). The lock guards records and live downloads; promises settle
 * outside it. A stale execution never touches a later start's record or partial file.
 */
internal object BackgroundDownloads {
  private const val HOOK_TIMEOUT_MS = 30_000L

  private val lock = Any()
  private val live = HashMap<String, BackgroundDownload>()

  /** Process lifetime: a React reload must not cancel record work or settlements. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  // Requests

  /** The app uses `Network`: drop promises of an ended runtime and reschedule lost jobs. */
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

  /** Claims the holds now, on the calling thread. */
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

  fun pending(): Promise<Array<BackgroundDownloadRecord>> = Promise.async(scope) {
    try {
      if (BackgroundDownloadSupport.isSupported) records() else emptyArray<BackgroundDownloadRecord>()
    } catch (error: Throwable) {
      throw FileSystemException.convert(error)
    }
  }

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

  /** Rejects before a record exists, as `download` does. */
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

  /** Null when [waiter] joined an active download. */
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

  private fun watchCancel(id: String, operation: HybridTransferOperation) {
    operation.onCancel { scope.launch { endEarly(id, byNotification = false) } }
  }

  fun cancelFromNotification(id: String) {
    scope.launch { endEarly(id, byNotification = true) }
  }

  /** A finished download stays finished (ADR-0001); a running job settles its own cancel. */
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

  /** Starts only after an earlier execution of the same download has ended. */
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

  fun activeRecord(download: BackgroundDownload): StoredBackgroundDownload? =
    synchronized(lock) { recordOf(download) }?.takeIf { it.state == BackgroundDownloadState.ACTIVE }

  /** Stored so a later process can continue the download. */
  fun checkpoint(download: BackgroundDownload, placed: DownloadResumeData) {
    val encoded = placed.encoded()
    synchronized(lock) {
      val record = recordOf(download) ?: return
      if (record.state == BackgroundDownloadState.ACTIVE && record.resume != encoded) {
        BackgroundDownloadStore.save(record.copy(resume = encoded))
      }
    }
  }

  /** The mark an attempt's progress is judged against. */
  fun partialLength(download: BackgroundDownload): Long {
    val data = synchronized(lock) { recordOf(download) }?.resumeData() ?: return 0
    return partialFile(data).fileMetadata()?.size ?: 0
  }

  /** Null once [download] ended or a later start took its id. Lock held. */
  private fun recordOf(download: BackgroundDownload): StoredBackgroundDownload? =
    if (live[download.id] === download) BackgroundDownloadStore.load(download.id) else null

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
   * A file that was complete when its install failed past the point of no return is kept, as
   * `download` keeps it.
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

  /** A notification Cancel with no JS waiting is stored, so a later attach rejects `cancelled`. */
  fun cancelled(download: BackgroundDownload) {
    // Read under the lock: endEarly records whose cancel it was inside the same locked section.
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
   * Ends [download] once; a replaced or ended download tells no one. The id is free before any
   * promise settles.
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

  /** An unstorable outcome drops its record: an active record left behind would run again. */
  private fun storeOutcome(record: StoredBackgroundDownload) {
    try {
      BackgroundDownloadStore.save(record)
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Cannot store a background download's outcome; its record is dropped", error)
      BackgroundDownloadStore.delete(record.id)
    }
  }

  /** A later start's partial file is never touched. */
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
   * The system schedules these jobs only for a visible app, and loses them at a reboot or a Task
   * Manager stop. Runs under the lock, so a start never races it.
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

  fun detachWaiters(id: String) {
    synchronized(lock) { requireLive(id).waiters.clear() }
  }

  suspend fun dropTransfer(id: String) {
    val download = synchronized(lock) { requireLive(id) }
    val run = synchronized(lock) { download.run }
    run?.stopFromOutside()
    cancelJob(download.jobId)
    run?.finished?.await()
  }

  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  fun runningNotificationId(id: String): Int = BackgroundDownloadNotification.id(requireRunning(id).jobId)

  suspend fun pressCancel(id: String) {
    val download = requireRunning(id)
    if (BackgroundDownloadSupport.hasJobs) {
      val context = ApplicationContext.application()
      context.sendBroadcast(BackgroundDownloadNotification.cancelIntent(context, id))
    }
    withTimeout(HOOK_TIMEOUT_MS) { download.ended.await() }
  }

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

  private fun requireRunning(id: String): BackgroundDownload = synchronized(lock) { live[id]?.takeIf { it.run != null } }
    ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background download with the id '$id' is running")

  private fun requireLive(id: String): BackgroundDownload = live[id]
    ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background download with the id '$id' is active")
}
