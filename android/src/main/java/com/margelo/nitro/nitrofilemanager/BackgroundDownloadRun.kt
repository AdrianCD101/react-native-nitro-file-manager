package com.margelo.nitro.nitrofilemanager

import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import kotlinx.coroutines.CompletableDeferred

/**
 * One execution of a background download's job: attempts from the partial file until the
 * download has an outcome, the device goes offline, or the system stops the job. A connection
 * failure is judged by progress (ADR-0032): an attempt that left the partial file longer than
 * it found it is followed by another, and one that did not ends the download `networkError`.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal class BackgroundDownloadRun(
  private val download: BackgroundDownload,
  private val job: BackgroundDownloadJob,
) {
  /** Completed when this execution has stopped touching the download. */
  val finished = CompletableDeferred<Unit>()

  /** The destination file's name for the notification, once a reply has named it. */
  @Volatile private var fileName: String? = null

  /** Ends this execution the way the system does, leaving the record active. */
  fun stopFromOutside() = job.stop()

  /** Runs on a transfer thread until the execution ends. */
  fun execute() {
    download.arbiter.allowCalls()
    job.onStop { download.arbiter.interruptCalls() }
    try {
      attempts()
    } catch (error: Throwable) {
      // Only record work can throw here; the download stays active and the system tries again.
      Log.w("NitroFileManager", "Background download run failed", error)
      job.finish(reschedule = true)
    } finally {
      BackgroundDownloads.runEnded(download, this)
      finished.complete(Unit)
    }
  }

  private fun attempts() {
    while (!job.isStopped) {
      val record = BackgroundDownloads.activeRecord(download)
      if (record == null) {
        job.finish(reschedule = false)
        return
      }
      when (attempt(record)) {
        BackgroundDownloadStep.AGAIN -> continue
        BackgroundDownloadStep.WAIT -> {
          job.finish(reschedule = true)
          return
        }
        BackgroundDownloadStep.ENDED -> {
          job.finish(reschedule = false)
          return
        }
        BackgroundDownloadStep.STOPPED -> return
      }
    }
  }

  private fun attempt(record: StoredBackgroundDownload): BackgroundDownloadStep {
    if (!job.isOnline(record.allowMetered)) return BackgroundDownloadStep.WAIT
    val before = BackgroundDownloads.partialLength(download)
    fileName = record.fileName()
    val progress = TransferProgressReporter { update -> report(update) }
    val transfer = DownloadTransfer(download.arbiter, record.plan(), download.holds, progress) { placed ->
      fileName = placed.name
      BackgroundDownloads.checkpoint(download, placed)
    }
    try {
      val file = transfer.run()
      BackgroundDownloads.completed(download, file.uri)
      return BackgroundDownloadStep.ENDED
    } catch (error: FileSystemException) {
      return afterFailure(error, record, before, transfer.committed)
    }
  }

  /** Decides what a failed attempt means. A cancel wins over a stop: its cleanup must still run. */
  private fun afterFailure(
    error: FileSystemException,
    record: StoredBackgroundDownload,
    before: Long,
    committed: Boolean,
  ): BackgroundDownloadStep {
    if (error.code == FileSystemErrorCode.CANCELLED) {
      BackgroundDownloads.cancelled(download)
      return BackgroundDownloadStep.ENDED
    }
    if (job.isStopped) return BackgroundDownloadStep.STOPPED
    if (error.code == FileSystemErrorCode.NETWORK_ERROR) {
      if (!job.isOnline(record.allowMetered)) return BackgroundDownloadStep.WAIT
      if (BackgroundDownloads.partialLength(download) > before) return BackgroundDownloadStep.AGAIN
    }
    BackgroundDownloads.failed(download, error, keepsCompletedFile = committed)
    return BackgroundDownloadStep.ENDED
  }

  private fun report(update: ByteProgress) {
    BackgroundDownloads.broadcast(download, update)
    job.show(fileName, update)
  }
}
