package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise

@Keep
@DoNotStrip
class HybridFileSystemTestHooks : HybridFileSystemTestHooksSpec() {
  override fun preparePublishFolderSymlink(): String {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "The Publish folder symlink fixture is iOS-only")
  }
  override fun removePublishFolderSymlink() {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "The Publish folder symlink fixture is iOS-only")
  }
  override fun createCacheSymlink(linkUri: String, targetUri: String) = CacheFixture.create(linkUri, targetUri)
  override fun setCacheFolderReadable(folderUri: String, readable: Boolean) =
    CacheFixture.setReadable(folderUri, readable)
  override fun missingPublishHostKey(key: PublishHostKey) {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Android Publish has no iOS Info.plist keys")
  }
  override fun failNextCopyCleanup() = CopyCleanupFaultSeam.arm()
  override fun resetCopyCleanupFault() = CopyCleanupFaultSeam.reset()
  override fun forceNextCopySwapFallback() {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "The directory swap fallback fault is iOS-only")
  }
  override fun resetCopySwapFallback() {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "The directory swap fallback fault is iOS-only")
  }
  override fun forceNextMoveAcrossVolumes() = MoveAcrossVolumesSeam.arm()
  override fun resetMoveAcrossVolumes() = MoveAcrossVolumesSeam.reset()
  override fun holdNextMoveAt(stage: MoveHoldStage, timeoutMs: Double) =
    FirstStepHoldSeam.move(stage).arm(timeoutMs)
  override fun awaitMoveHold(stage: MoveHoldStage, timeoutMs: Double): Promise<Unit> {
    val seam = FirstStepHoldSeam.move(stage)
    val timeout = seam.validateTimeout(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { seam.awaitArrival(timeout) }
  }
  override fun releaseMoveHold(stage: MoveHoldStage): Boolean =
    FirstStepHoldSeam.move(stage).releaseAndCheckParked()
  override fun skipNextChildDocumentCheck() = ChildDocumentCheckSeam.arm()
  override fun resetChildDocumentCheck() = ChildDocumentCheckSeam.reset()
  override fun holdNextRequest(timeoutMs: Double) = FirstStepHoldSeam.request.arm(timeoutMs)
  override fun awaitRequestHold(timeoutMs: Double): Promise<Unit> {
    val timeout = FirstStepHoldSeam.request.validateTimeout(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { FirstStepHoldSeam.request.awaitArrival(timeout) }
  }
  override fun releaseRequestHold() = FirstStepHoldSeam.request.release()
  override fun holdNextPublish(timeoutMs: Double) = FirstStepHoldSeam.publish.arm(timeoutMs)
  override fun awaitPublishHold(timeoutMs: Double): Promise<Unit> {
    val timeout = FirstStepHoldSeam.publish.validateTimeout(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { FirstStepHoldSeam.publish.awaitArrival(timeout) }
  }
  override fun releasePublishHold() = FirstStepHoldSeam.publish.release()
}
