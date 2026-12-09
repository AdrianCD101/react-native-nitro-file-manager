package com.margelo.nitro.nitrofilemanager

import android.os.Build
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise

/**
 * Test-only transfer holds: after a transfer's first chunk, and after it finished but before it
 * settles. Background downloads and uploads have holds of their own and the seams of
 * [BackgroundDownloads] and [BackgroundUploads].
 */
@Keep
@DoNotStrip
class HybridNetworkTestHooks : HybridNetworkTestHooksSpec() {
  override fun holdNextTransfer(stage: TransferHoldStage, timeoutMs: Double) = stage.holdSeam.arm(timeoutMs)

  override fun awaitTransferHold(stage: TransferHoldStage, timeoutMs: Double): Promise<Unit> {
    val seam = stage.holdSeam
    val timeout = seam.validateTimeout(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { seam.awaitArrival(timeout) }
  }

  override fun releaseTransferHolds() {
    FirstStepHoldSeam.transferChunk.release()
    FirstStepHoldSeam.transferSettle.release()
  }

  override fun holdNextBackgroundDownload(stage: TransferHoldStage, timeoutMs: Double) = stage.backgroundHoldSeam.arm(timeoutMs)

  override fun awaitBackgroundDownloadHold(stage: TransferHoldStage, timeoutMs: Double): Promise<Unit> {
    val seam = stage.backgroundHoldSeam
    val timeout = seam.validateTimeout(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { seam.awaitArrival(timeout) }
  }

  override fun releaseBackgroundDownloadHolds() {
    FirstStepHoldSeam.backgroundChunk.release()
    FirstStepHoldSeam.backgroundSettle.release()
  }

  override fun setBackgroundDownloadsUnsupported(unsupported: Boolean) {
    BackgroundDownloadSeams.unsupported = unsupported
  }

  override fun simulateBackgroundApp(simulated: Boolean) {
    BackgroundDownloadSeams.backgroundSimulated = simulated
  }

  override fun denyUserInitiatedJobs(denied: Boolean) {
    BackgroundDownloadSeams.userInitiatedJobsDenied = denied
  }

  override fun detachBackgroundDownloadWaiters(id: String): Promise<Unit> = seam { BackgroundDownloads.detachWaiters(id) }

  override fun dropBackgroundDownloadTransfer(id: String): Promise<Unit> = seam { BackgroundDownloads.dropTransfer(id) }

  override fun pressBackgroundDownloadCancel(id: String): Promise<Unit> = seam { BackgroundDownloads.pressCancel(id) }

  override fun backgroundDownloadNotification(id: String): Promise<TransferNotificationReadback> =
    Promise.async(PickerDispatcher.io) {
      try {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) throw noJobs()
        TransferNotificationInspector.read(BackgroundDownloads.runningNotificationId(id))
      } catch (error: Throwable) {
        throw FileSystemException.convert(error)
      }
    }

  override fun resetBackgroundDownloads(): Promise<Unit> = seam { BackgroundDownloads.reset() }

  override fun holdNextBackgroundUpload(stage: TransferHoldStage, timeoutMs: Double) = stage.backgroundUploadHoldSeam.arm(timeoutMs)

  override fun awaitBackgroundUploadHold(stage: TransferHoldStage, timeoutMs: Double): Promise<Unit> {
    val seam = stage.backgroundUploadHoldSeam
    val timeout = seam.validateTimeout(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { seam.awaitArrival(timeout) }
  }

  override fun releaseBackgroundUploadHolds() {
    FirstStepHoldSeam.backgroundUploadChunk.release()
    FirstStepHoldSeam.backgroundUploadSettle.release()
  }

  override fun setBackgroundUploadsUnsupported(unsupported: Boolean) {
    BackgroundUploadSeams.unsupported = unsupported
  }

  override fun detachBackgroundUploadWaiters(id: String): Promise<Unit> = seam { BackgroundUploads.detachWaiters(id) }

  override fun dropBackgroundUploadTransfer(id: String): Promise<Unit> = seam { BackgroundUploads.dropTransfer(id) }

  override fun pressBackgroundUploadCancel(id: String): Promise<Unit> = seam { BackgroundUploads.pressCancel(id) }

  override fun backgroundUploadNotification(id: String): Promise<TransferNotificationReadback> =
    Promise.async(PickerDispatcher.io) {
      try {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) throw noJobs()
        TransferNotificationInspector.read(BackgroundUploads.runningNotificationId(id))
      } catch (error: Throwable) {
        throw FileSystemException.convert(error)
      }
    }

  override fun countBackgroundUploadSnapshots(): Promise<Double> = Promise.async(PickerDispatcher.io) {
    try {
      BackgroundUploads.snapshotCount().toDouble()
    } catch (error: Throwable) {
      throw FileSystemException.convert(error)
    }
  }

  override fun resetBackgroundUploads(): Promise<Unit> = seam { BackgroundUploads.reset() }

  /** Below Android 14 there are no user-initiated jobs, so no transfer notification. */
  private fun noJobs() = FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background transfers need Android 14 (API 34)")

  /** Runs a background transfer seam off the JS thread; every failure rejects as a [FileSystemException]. */
  private fun seam(work: suspend () -> Unit): Promise<Unit> = Promise.async(PickerDispatcher.io) {
    try {
      work()
    } catch (error: Throwable) {
      throw FileSystemException.convert(error)
    }
  }
}
