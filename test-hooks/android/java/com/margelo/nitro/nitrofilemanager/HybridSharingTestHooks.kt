package com.margelo.nitro.nitrofilemanager

import android.content.ComponentName
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise

/** Test-only root for the share preparation hold and share-cache inspection. */
@Keep
@DoNotStrip
class HybridSharingTestHooks : HybridSharingTestHooksSpec() {
  private val cachedStagingDirectoryUri = canonicalTestCacheDirectoryUri(SharingStore.DIRECTORY)

  init {
    SharingTestSeams.attach(NitroModules.applicationContext)
    // Observe from construction, so the host's later stops are all seen.
    SharingHostLifecycle.observe()
    // Recording starts with the hooks; an app without them never keeps what it shares.
    SharingFaultSeams.recordsPresentations = true
  }

  override val holdStatus: ShareHoldStatus get() = SharingTestSeams.current
  override val releaseOnNextPresentationArmed: Boolean get() = SharingTestSeams.releaseOnNextPresentationArmed
  override val releaseOnBackgroundArmed: Boolean get() = SharingTestSeams.releaseOnBackgroundArmed
  override val backgroundSimulated: Boolean get() = SharingTestSeams.backgroundSimulated
  override val shareCopyFailureArmed: Boolean get() = SharingFaultSeams.copyFailureArmed
  override val shareCleanupFailureArmed: Boolean get() = SharingFaultSeams.cleanupFailureArmed
  override val shareCleanupAttempts: Double get() = SharingFaultSeams.cleanupAttempts.toDouble()
  override val shareCleanupFailures: Double get() = SharingFaultSeams.cleanupFailures.toDouble()
  override val sharePresentationAttempts: Double get() = SharingFaultSeams.sharePresentationAttempts.toDouble()
  override val openInPresentationAttempts: Double get() = SharingFaultSeams.openInPresentationAttempts.toDouble()
  override val liveOperations: Double get() = SharingFaultSeams.liveOperations.toDouble()
  override val openInSessionsLive: Double get() = SharingFaultSeams.openInSessionsLive.toDouble()
  override val openInAccessLeases: Double get() = SharingFaultSeams.openInAccessLeases.toDouble()
  override val lastSharePresentation: SharePresentation? get() = SharingFaultSeams.lastPresentation
  override var recordsPresentations: Boolean
    get() = SharingFaultSeams.recordsPresentations
    set(value) { SharingFaultSeams.recordsPresentations = value }
  override val sharePresentationDeclineArmed: Boolean get() = SharingFaultSeams.presentationDeclineArmed
  override val shareTargetScripted: Boolean get() = SharingFaultSeams.shareTargetScripted
  override val openInPresentationFailureArmed: Boolean get() = false
  override val activityCompletionFailureArmed: Boolean get() = false
  override val sweepFailureArmed: Boolean get() = SharingFaultSeams.sweepFailureArmed

  override val stagingDirectory: String get() = cachedStagingDirectoryUri

  override fun holdNextShare(stage: ShareHoldStage, timeoutMs: Double) = SharingTestSeams.arm(stage, timeoutMilliseconds(timeoutMs))

  override fun awaitHold(timeoutMs: Double): Promise<ShareHoldStatus> {
    val timeout = timeoutMilliseconds(timeoutMs)
    return Promise.async(SharingDispatcher.completion) { SharingTestSeams.awaitHeld(timeout) }
  }

  override fun releaseHold() = SharingTestSeams.release()

  override fun releaseHoldOnNextPresentation() = SharingTestSeams.releaseOnNextPresentation()

  override fun releaseHoldOnBackground() {
    SharingHostLifecycle.observe()
    SharingTestSeams.releaseOnBackground()
  }

  override fun simulateBackground(): Promise<Unit> =
    Promise.async(SharingDispatcher.main) { SharingHostLifecycle.simulateBackground() }

  override fun simulateForeground(): Promise<Unit> =
    Promise.async(SharingDispatcher.main) { SharingHostLifecycle.simulateForeground() }

  override fun listBatches(): Promise<Array<ShareBatchRecord>> =
    Promise.async(SharingDispatcher.io) { converting { SharingStoreInspector.list().toTypedArray() } }

  override fun seedBatch(state: ShareBatchState, expiresAt: Double?): Promise<String> =
    Promise.async(SharingDispatcher.io) { converting { SharingStoreInspector.seed(state, expiresAt) } }

  override fun sweep(now: Double): Promise<Unit> =
    Promise.async(SharingDispatcher.io) { converting { SharingStoreInspector.sweep(now) } }

  override fun reset() = resetSeams()

  /** Android opens through an intent chooser; there is no open-in delegate to observe. */
  override fun openInCallbacks(): Array<OpenInCallback> = emptyArray()

  override fun clearOpenInCallbacks() = Unit

  override fun failNextShareCopy(attachmentIndex: Double) {
    if (!attachmentIndex.isFinite() || attachmentIndex < 0 || attachmentIndex != Math.floor(attachmentIndex) ||
      attachmentIndex > Int.MAX_VALUE) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "attachmentIndex must be a non-negative integer")
    }
    SharingFaultSeams.armCopyFailure(attachmentIndex.toInt())
  }

  override fun overstateNextShareEstimate(extraBytes: Double) {
    if (!extraBytes.isFinite() || extraBytes < 0 || extraBytes != Math.floor(extraBytes)) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "extraBytes must be a non-negative integer")
    }
    SharingFaultSeams.armEstimateExcess(extraBytes)
  }

  override fun declineNextSharePresentation() = SharingFaultSeams.armPresentationDecline()

  override fun failNextOpenInPresentation() {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME,
      "Android opens through an intent chooser; there is no open-in menu presentation to refuse")
  }

  override fun failNextActivityCompletion() {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME,
      "Android observes chooser selection, not an activity completion that can report an error")
  }

  override fun scriptNextShareTarget(component: String) {
    if (ComponentName.unflattenFromString(component) == null) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "component must be a flattened ComponentName such as com.pkg/.Receiver")
    }
    SharingFaultSeams.armScriptedTarget(component)
  }

  override fun failNextShareCleanup() = SharingFaultSeams.armCleanupFailure()

  override fun failNextSweep() = SharingFaultSeams.armSweepFailure()

  // A runtime teardown must never leave a share parked until its timeout.
  override fun dispose() {
    resetSeams()
    super.dispose()
  }

  private fun resetSeams() {
    SharingTestSeams.reset()
    SharingFaultSeams.reset()
  }

  private inline fun <T> converting(work: () -> T): T =
    try { work() } catch (error: Throwable) { throw FileSystemException.convert(error) }
}
