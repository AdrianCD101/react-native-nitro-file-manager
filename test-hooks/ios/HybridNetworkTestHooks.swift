import Foundation
import NitroModules

/// Test-only transfer holds: after a transfer's first chunk, and after it finished but before it
/// settles. Background downloads and uploads have holds of their own and the seams of
/// `BackgroundDownloads` and `BackgroundUploads`.
final class HybridNetworkTestHooks: HybridNetworkTestHooksSpec {
  private static let holdQueue = DispatchQueue(label: "nitro.network.test-hooks", qos: .userInitiated, attributes: .concurrent)

  func holdNextTransfer(stage: TransferHoldStage, timeoutMs: Double) throws {
    try stage.holdSeam.arm(timeoutMs: timeoutMs)
  }

  func awaitTransferHold(stage: TransferHoldStage, timeoutMs: Double) throws -> Promise<Void> {
    let seam = stage.holdSeam
    try seam.validateTimeout(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try seam.awaitArrival(timeoutMs: timeoutMs) }
  }

  func releaseTransferHolds() throws {
    FirstStepHoldSeam.transferChunk.release()
    FirstStepHoldSeam.transferSettle.release()
  }

  func holdNextBackgroundDownload(stage: TransferHoldStage, timeoutMs: Double) throws {
    try stage.backgroundHoldSeam.arm(timeoutMs: timeoutMs)
  }

  func awaitBackgroundDownloadHold(stage: TransferHoldStage, timeoutMs: Double) throws -> Promise<Void> {
    let seam = stage.backgroundHoldSeam
    try seam.validateTimeout(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try seam.awaitArrival(timeoutMs: timeoutMs) }
  }

  func releaseBackgroundDownloadHolds() throws {
    FirstStepHoldSeam.backgroundChunk.release()
    FirstStepHoldSeam.backgroundSettle.release()
  }

  func setBackgroundDownloadsUnsupported(unsupported: Bool) throws {
    BackgroundDownloadSeams.unsupported = unsupported
  }

  func simulateBackgroundApp(simulated: Bool) throws {
    BackgroundDownloadSeams.backgroundSimulated = simulated
  }

  func denyUserInitiatedJobs(denied: Bool) throws {
    throw FileSystemError(.unsupportedScheme, "iOS has no user-initiated jobs; background transfers use a URLSession")
  }

  func detachBackgroundDownloadWaiters(id: String) throws -> Promise<Void> {
    BackgroundDownloads.shared.detachWaiters(of: id)
  }

  func dropBackgroundDownloadTransfer(id: String) throws -> Promise<Void> {
    BackgroundDownloads.shared.dropTransfer(of: id)
  }

  /// iOS shows no notification for a background download, so there is no Cancel to press.
  func pressBackgroundDownloadCancel(id: String) throws -> Promise<Void> {
    Promise.rejected(withError: FileSystemError(.unsupported, "iOS shows no background download notification"))
  }

  /// iOS shows no notification for a background download, so there is nothing to read.
  func backgroundDownloadNotification(id: String) throws -> Promise<TransferNotificationInspection> {
    Promise.rejected(withError: FileSystemError(.unsupported, "iOS shows no background download notification"))
  }

  func resetBackgroundDownloads() throws -> Promise<Void> { BackgroundDownloads.shared.reset() }

  func holdNextBackgroundUpload(stage: TransferHoldStage, timeoutMs: Double) throws {
    try stage.backgroundUploadHoldSeam.arm(timeoutMs: timeoutMs)
  }

  func awaitBackgroundUploadHold(stage: TransferHoldStage, timeoutMs: Double) throws -> Promise<Void> {
    let seam = stage.backgroundUploadHoldSeam
    try seam.validateTimeout(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try seam.awaitArrival(timeoutMs: timeoutMs) }
  }

  func releaseBackgroundUploadHolds() throws {
    FirstStepHoldSeam.backgroundUploadChunk.release()
    FirstStepHoldSeam.backgroundUploadSettle.release()
  }

  func setBackgroundUploadsUnsupported(unsupported: Bool) throws {
    BackgroundUploadSeams.unsupported = unsupported
  }

  func detachBackgroundUploadWaiters(id: String) throws -> Promise<Void> {
    BackgroundUploads.shared.detachWaiters(of: id)
  }

  func dropBackgroundUploadTransfer(id: String) throws -> Promise<Void> {
    BackgroundUploads.shared.dropTransfer(of: id)
  }

  /// iOS shows no notification for a background upload, so there is no Cancel to press.
  func pressBackgroundUploadCancel(id: String) throws -> Promise<Void> {
    Promise.rejected(withError: FileSystemError(.unsupported, "iOS shows no background upload notification"))
  }

  /// iOS shows no notification for a background upload, so there is nothing to read.
  func backgroundUploadNotification(id: String) throws -> Promise<TransferNotificationInspection> {
    Promise.rejected(withError: FileSystemError(.unsupported, "iOS shows no background upload notification"))
  }

  func countBackgroundUploadSnapshots() throws -> Promise<Double> { BackgroundUploads.shared.snapshotCount() }

  func resetBackgroundUploads() throws -> Promise<Void> { BackgroundUploads.shared.reset() }
}
