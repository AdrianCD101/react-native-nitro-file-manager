import Foundation
import NitroModules

/// Test-only host-key injection and the deterministic first-chunk barrier.
final class HybridFileSystemTestHooks: HybridFileSystemTestHooksSpec {
  private static let holdQueue = DispatchQueue(label: "nitro.filesystem.test-hooks", qos: .userInitiated, attributes: .concurrent)
  func preparePublishFolderSymlink() throws -> String { try PublishSymlinkFixture.prepare() }
  func removePublishFolderSymlink() throws { try PublishSymlinkFixture.remove() }
  func createCacheSymlink(linkUri: String, targetUri: String) throws {
    try CacheFixture.create(at: linkUri, to: targetUri)
  }
  func setCacheFolderReadable(folderUri: String, readable: Bool) throws {
    try CacheFixture.setReadable(readable, folderURI: folderUri)
  }
  func missingPublishHostKey(key: PublishHostKey) throws { PublishTestSeams.shared.scriptMissingKey(key) }
  func failNextCopyCleanup() throws { CopyCleanupFaultSeam.shared.arm() }
  func resetCopyCleanupFault() throws { CopyCleanupFaultSeam.shared.reset() }
  func forceNextCopySwapFallback() throws { CopySwapFaultSeam.shared.arm() }
  func resetCopySwapFallback() throws { CopySwapFaultSeam.shared.reset() }
  func forceNextMoveAcrossVolumes() throws { MoveAcrossVolumesSeam.shared.arm() }
  func resetMoveAcrossVolumes() throws { MoveAcrossVolumesSeam.shared.reset() }
  func holdNextMoveAt(stage: MoveHoldStage, timeoutMs: Double) throws {
    try FirstStepHoldSeam.move(at: stage).arm(timeoutMs: timeoutMs)
  }
  func awaitMoveHold(stage: MoveHoldStage, timeoutMs: Double) throws -> Promise<Void> {
    let seam = FirstStepHoldSeam.move(at: stage)
    try seam.validateTimeout(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try seam.awaitArrival(timeoutMs: timeoutMs) }
  }
  func releaseMoveHold(stage: MoveHoldStage) throws -> Bool {
    FirstStepHoldSeam.move(at: stage).releaseAndCheckParked()
  }
  /// Picked folders on iOS are `file://` and have no provider to ask.
  func skipNextChildDocumentCheck() throws {
    throw FileSystemError(.unsupportedScheme, "The provider child-document check is Android-only")
  }
  func resetChildDocumentCheck() throws {
    throw FileSystemError(.unsupportedScheme, "The provider child-document check is Android-only")
  }
  func holdNextRequest(timeoutMs: Double) throws { try FirstStepHoldSeam.request.arm(timeoutMs: timeoutMs) }
  func awaitRequestHold(timeoutMs: Double) throws -> Promise<Void> {
    try FirstStepHoldSeam.request.validateTimeout(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try FirstStepHoldSeam.request.awaitArrival(timeoutMs: timeoutMs) }
  }
  func releaseRequestHold() throws { FirstStepHoldSeam.request.release() }
  func holdNextPublish(timeoutMs: Double) throws { try FirstStepHoldSeam.publish.arm(timeoutMs: timeoutMs) }
  func awaitPublishHold(timeoutMs: Double) throws -> Promise<Void> {
    try FirstStepHoldSeam.publish.validateTimeout(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try FirstStepHoldSeam.publish.awaitArrival(timeoutMs: timeoutMs) }
  }
  func releasePublishHold() throws { FirstStepHoldSeam.publish.release() }
}
