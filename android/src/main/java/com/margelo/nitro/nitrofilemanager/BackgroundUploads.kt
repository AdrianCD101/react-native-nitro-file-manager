package com.margelo.nitro.nitrofilemanager

import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/**
 * Background uploads (ADR-0036). The lock guards records and live uploads; promises settle
 * outside it. A job writes the snapshot only when the process that began the upload died.
 */
internal object BackgroundUploads {
  private const val HOOK_TIMEOUT_MS = 30_000L

  private val lock = Any()
  private val live = HashMap<String, BackgroundUpload>()

  /** Process lifetime: a React reload must not cancel record work or settlements. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  // Requests

  /** The app uses `Network`: drop promises of an ended runtime and reschedule lost jobs. */
  fun wake() {
    if (!BackgroundDownloadSupport.hasJobs) return
    scope.launch {
      try {
        synchronized(lock) {
          live.values.forEach { upload -> upload.waiters.removeAll { !it.isAlive } }
          BackgroundUploadStore.deleteOrphanSnapshots()
        }
        scheduleLostJobs()
      } catch (error: Throwable) {
        Log.w("NitroFileManager", "Background upload wake failed", error)
      }
    }
  }

  /** Writes the snapshot here, in the app's process, whether or not the job can run yet. */
  fun start(
    draft: StoredBackgroundUpload,
    source: UnifiedFile,
    operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<BackgroundUploadResult> {
    val promise = Promise<BackgroundUploadResult>()
    val waiter = BackgroundUploadWaiter(promise, operation, onProgress)
    val access: AutoCloseable = (source as? AccessLeasedFile)?.retainAccess() ?: AutoCloseable {}
    scope.launch {
      try {
        operation.begin()
        val (record, upload) = register(draft, waiter, source, access)
        watchCancel(record.id, operation)
        writeSnapshot(upload, record, source)
      } catch (error: Throwable) {
        access.close()
        promise.reject(FileSystemException.convert(error))
      }
    }
    return promise
  }

  /** A job that starts meanwhile waits for this. */
  private fun writeSnapshot(upload: BackgroundUpload, record: StoredBackgroundUpload, source: UnifiedFile) {
    try {
      val written = BackgroundUploadSnapshot.write(record, source) { upload.arbiter.requireActive() }
      if (snapshotted(upload, written)) {
        broadcast(upload, ByteProgress(0.0, written.snapshotSize?.toDouble()))
      }
    } catch (error: Throwable) {
      if (isCancelled(upload)) cancelled(upload) else failed(upload, FileSystemException.convert(error))
      cancelJob(upload.jobId)
    } finally {
      upload.snapshotWrite?.complete(Unit)
    }
  }

  fun pending(): Promise<Array<BackgroundUploadRecord>> = Promise.async(scope) {
    try {
      if (BackgroundUploadSupport.isSupported) records() else emptyArray<BackgroundUploadRecord>()
    } catch (error: Throwable) {
      throw FileSystemException.convert(error)
    }
  }

  fun attach(
    id: String,
    operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<BackgroundUploadResult> {
    val promise = Promise<BackgroundUploadResult>()
    val waiter = BackgroundUploadWaiter(promise, operation, onProgress)
    scope.launch {
      try {
        val outcome = join(id, waiter)
        if (outcome != null) {
          deliver(outcome, waiter)
        } else {
          // An operation that is already cancelled cancels the upload here, at once.
          watchCancel(id, operation)
          scheduleLostJobs()
        }
      } catch (error: Throwable) {
        promise.reject(FileSystemException.convert(error))
      }
    }
    return promise
  }

  private fun records(): Array<BackgroundUploadRecord> {
    scheduleLostJobs()
    return synchronized(lock) { BackgroundUploadStore.all() }.map { it.toRecord() }.toTypedArray()
  }

  private fun register(
    draft: StoredBackgroundUpload,
    waiter: BackgroundUploadWaiter,
    source: UnifiedFile,
    access: AutoCloseable,
  ): Pair<StoredBackgroundUpload, BackgroundUpload> = synchronized(lock) {
    if (live.containsKey(draft.id) || BackgroundUploadStore.load(draft.id) != null) {
      throw FileSystemException(
        FileSystemErrorCode.ALREADY_EXISTS,
        "A background upload with the id '${draft.id}' still has a record; attach to it first",
      )
    }
    val nextJobId = (BackgroundUploadStore.all().maxOfOrNull { it.jobId } ?: 0) + 1
    val record = draft.copy(jobId = nextJobId)
    BackgroundUploadStore.save(record)
    val upload = BackgroundUpload(record.id, record.jobId)
    upload.waiters.add(waiter)
    // Set before the job exists, so a job that starts at once waits for this process's snapshot.
    upload.snapshotWrite = CompletableDeferred()
    live[record.id] = upload
    try {
      if (!scheduleJob(record)) throw refusedJob()
    } catch (error: Throwable) {
      live.remove(record.id)
      BackgroundUploadStore.delete(record.id)
      throw error
    }
    // Still under the lock, so the job cannot claim the upload before it has its source.
    upload.adoptSource(source, access)
    return@synchronized record to upload
  }

  /** Null when [waiter] joined an active upload. */
  private fun join(id: String, waiter: BackgroundUploadWaiter): StoredBackgroundUpload? = synchronized(lock) {
    val record = (if (BackgroundUploadSupport.isSupported) BackgroundUploadStore.load(id) else null)
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background upload has the id '$id'")
    if (record.state != BackgroundUploadState.ACTIVE) {
      BackgroundUploadStore.delete(id)
      return@synchronized record
    }
    val upload = live.getOrPut(id) { BackgroundUpload(id, record.jobId) }
    upload.waiters.add(waiter)
    return@synchronized null
  }

  private fun deliver(record: StoredBackgroundUpload, waiter: BackgroundUploadWaiter) {
    if (record.state == BackgroundUploadState.COMPLETED) {
      waiter.promise.resolve(record.result())
    } else {
      waiter.promise.reject(record.storedError())
    }
  }

  // Cancel

  private fun watchCancel(id: String, operation: HybridTransferOperation) {
    operation.onCancel { scope.launch { endEarly(id, byNotification = false) } }
  }

  fun cancelFromNotification(id: String) {
    scope.launch { endEarly(id, byNotification = true) }
  }

  /** A replied upload stays finished (ADR-0001); a running job settles its own cancel. */
  private fun endEarly(id: String, byNotification: Boolean) {
    val idle = synchronized(lock) {
      val upload = live[id] ?: return
      if (!upload.arbiter.cancelIfActive()) return
      upload.cancelledByNotification = byNotification
      if (upload.run != null) return
      upload
    }
    try {
      cancelJob(idle.jobId)
      cancelled(idle)
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Background upload cancel failed", error)
    }
  }

  // The job's side

  /** Starts only after an earlier execution of the same upload has ended. */
  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  fun runJob(job: BackgroundUploadJob) {
    NetworkHttpClient.scope.launch {
      val run = try {
        synchronized(lock) { live[job.uploadId]?.run }?.finished?.await()
        synchronized(lock) { live[job.uploadId]?.snapshotWrite }?.await()
        claimRun(job)
      } catch (error: Throwable) {
        Log.w("NitroFileManager", "Background upload job could not start", error)
        null
      }
      if (run == null) job.finish(reschedule = false) else run.execute()
    }
  }

  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  private fun claimRun(job: BackgroundUploadJob): BackgroundUploadRun? = synchronized(lock) {
    val record = BackgroundUploadStore.load(job.uploadId)?.takeIf { it.state == BackgroundUploadState.ACTIVE }
      ?: return@synchronized null
    val upload = live.getOrPut(record.id) { BackgroundUpload(record.id, record.jobId) }
    if (upload.run != null) return@synchronized null
    val run = BackgroundUploadRun(upload, job)
    upload.run = run
    return@synchronized run
  }

  fun runEnded(upload: BackgroundUpload, run: BackgroundUploadRun) {
    synchronized(lock) { if (upload.run === run) upload.run = null }
  }

  fun activeRecord(id: String): StoredBackgroundUpload? =
    synchronized(lock) { BackgroundUploadStore.load(id) }?.takeIf { it.state == BackgroundUploadState.ACTIVE }

  fun sourceOf(upload: BackgroundUpload, record: StoredBackgroundUpload): UnifiedFile =
    synchronized(lock) { upload.source } ?: record.source()

  /** False when the upload ended meanwhile; its snapshot is deleted then. */
  fun snapshotted(upload: BackgroundUpload, written: StoredBackgroundUpload): Boolean = synchronized(lock) {
    upload.releaseSource()
    val record = BackgroundUploadStore.load(upload.id)
    if (live[upload.id] !== upload || record == null || record.state != BackgroundUploadState.ACTIVE) {
      BackgroundUploadStore.deleteSnapshot(written)
      return@synchronized false
    }
    BackgroundUploadStore.save(written.copy(mostSent = record.mostSent))
    return@synchronized true
  }

  /** Kept for the attempts of a later execution. */
  fun recordMostSent(id: String, sent: Long) {
    synchronized(lock) {
      val record = BackgroundUploadStore.load(id) ?: return
      if (record.state == BackgroundUploadState.ACTIVE && sent > record.mostSent) {
        BackgroundUploadStore.save(record.copy(mostSent = sent))
      }
    }
  }

  fun broadcast(upload: BackgroundUpload, progress: ByteProgress) {
    val listeners = synchronized(lock) { upload.waiters.filter { it.isAlive }.mapNotNull { it.onProgress } }
    listeners.forEach { it(progress) }
  }

  // Outcomes

  /** Any reply status completes the upload. */
  fun completed(upload: BackgroundUpload, status: Int, headers: Map<String, String>) {
    val waiters = settle(upload) {
      it.copy(state = BackgroundUploadState.COMPLETED, status = status, responseHeaders = headers)
    }
    val result = BackgroundUploadResult(status.toDouble(), headers)
    waiters.forEach { it.promise.resolve(result) }
  }

  fun failed(upload: BackgroundUpload, error: FileSystemException) {
    val waiters = settle(upload) {
      it.copy(state = BackgroundUploadState.FAILED, errorCode = error.code.rawValue, errorMessage = error.detail)
    }
    waiters.forEach { it.promise.reject(error) }
  }

  /** A notification Cancel with no JS waiting is stored, so a later attach rejects `cancelled`. */
  fun cancelled(upload: BackgroundUpload) {
    // Read under the lock: endEarly records whose cancel it was inside the same locked section.
    val byNotification = synchronized(lock) { upload.cancelledByNotification }
    val cancelled = FileSystemException(FileSystemErrorCode.CANCELLED, "Transfer was cancelled")
    val waiters = settle(upload, keepsOutcome = byNotification) {
      it.copy(state = BackgroundUploadState.FAILED, errorCode = cancelled.code.rawValue, errorMessage = cancelled.detail)
    }
    waiters.forEach { it.promise.reject(cancelled) }
  }

  /**
   * Ends [upload] once; a replaced or ended upload tells no one. The id is free before any
   * promise settles.
   */
  private fun settle(
    upload: BackgroundUpload,
    keepsOutcome: Boolean = true,
    outcome: (StoredBackgroundUpload) -> StoredBackgroundUpload,
  ): List<BackgroundUploadWaiter> {
    val waiting = synchronized(lock) {
      if (live[upload.id] !== upload) return@synchronized null
      live.remove(upload.id)
      upload.releaseSource()
      val alive = upload.waiters.filter { it.isAlive }
      val record = BackgroundUploadStore.load(upload.id)
      record?.let(BackgroundUploadStore::deleteSnapshot)
      if (alive.isEmpty() && keepsOutcome && record != null) {
        storeOutcome(outcome(record))
      } else {
        BackgroundUploadStore.delete(upload.id)
      }
      alive
    }
    upload.ended.complete(Unit)
    return waiting.orEmpty()
  }

  /** An unstorable outcome drops its record: an active record left behind would be sent again. */
  private fun storeOutcome(record: StoredBackgroundUpload) {
    try {
      BackgroundUploadStore.save(record)
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Cannot store a background upload's outcome; its record is dropped", error)
      BackgroundUploadStore.delete(record.id)
    }
  }

  private fun isCancelled(upload: BackgroundUpload): Boolean = try {
    upload.arbiter.requireActive()
    false
  } catch (_: FileSystemException) {
    true
  }

  // Jobs

  /**
   * The system schedules these jobs only for a visible app, and loses them at a reboot or a Task
   * Manager stop. Runs under the lock, so a start never races it.
   */
  private fun scheduleLostJobs() {
    if (!BackgroundUploadSupport.isSupported || !AppForeground.isForeground) return
    synchronized(lock) {
      for (record in BackgroundUploadStore.all()) {
        val idle = record.state == BackgroundUploadState.ACTIVE && live[record.id]?.run == null
        if (idle && !jobScheduled(record.jobId)) scheduleJob(record)
      }
    }
  }

  private fun scheduleJob(record: StoredBackgroundUpload): Boolean =
    BackgroundDownloadSupport.hasJobs && BackgroundUploadJobs.schedule(record)

  private fun refusedJob(): FileSystemException =
    if (BackgroundDownloadSupport.hasJobs) {
      BackgroundUploadJobs.refusal()
    } else {
      FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background uploads need Android 14 (API 34) or later")
    }

  private fun jobScheduled(jobId: Int): Boolean =
    BackgroundDownloadSupport.hasJobs && BackgroundUploadJobs.isScheduled(jobId)

  private fun cancelJob(jobId: Int) {
    if (BackgroundDownloadSupport.hasJobs) BackgroundUploadJobs.cancel(jobId)
  }

  // Test seams

  fun detachWaiters(id: String) {
    synchronized(lock) { requireLive(id).waiters.clear() }
  }

  suspend fun dropTransfer(id: String) {
    val upload = synchronized(lock) { requireLive(id) }
    val run = synchronized(lock) { upload.run }
    run?.stopFromOutside()
    cancelJob(upload.jobId)
    run?.finished?.await()
  }

  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  fun runningNotificationId(id: String): Int = BackgroundUploadNotification.id(requireRunning(id).jobId)

  suspend fun pressCancel(id: String) {
    val upload = requireRunning(id)
    if (BackgroundDownloadSupport.hasJobs) {
      val context = ApplicationContext.application()
      context.sendBroadcast(BackgroundUploadNotification.cancelIntent(context, id))
    }
    withTimeout(HOOK_TIMEOUT_MS) { upload.ended.await() }
  }

  fun snapshotCount(): Int = synchronized(lock) { BackgroundUploadStore.snapshotCount() }

  suspend fun reset() {
    BackgroundUploadSeams.reset()
    FirstStepHoldSeam.backgroundUploadChunk.release()
    FirstStepHoldSeam.backgroundUploadSettle.release()
    val uploads = synchronized(lock) { live.values.toList().onEach { it.waiters.clear() } }
    for (upload in uploads) {
      val run = synchronized(lock) { upload.run }
      endEarly(upload.id, byNotification = false)
      run?.let { withTimeout(HOOK_TIMEOUT_MS) { it.finished.await() } }
      // A snapshot the start is still writing stops at its next chunk and deletes its file.
      upload.snapshotWrite?.let { withTimeout(HOOK_TIMEOUT_MS) { it.await() } }
    }
    for (record in synchronized(lock) { BackgroundUploadStore.all() }) {
      cancelJob(record.jobId)
      synchronized(lock) {
        BackgroundUploadStore.delete(record.id)
        live.remove(record.id)?.releaseSource()
      }
    }
    synchronized(lock) { BackgroundUploadStore.deleteAllSnapshots() }
  }

  private fun requireRunning(id: String): BackgroundUpload = synchronized(lock) { live[id]?.takeIf { it.run != null } }
    ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background upload with the id '$id' is running")

  private fun requireLive(id: String): BackgroundUpload = live[id]
    ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No background upload with the id '$id' is active")
}
