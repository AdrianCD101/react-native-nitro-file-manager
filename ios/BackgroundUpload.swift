import Foundation

/// One arbiter decides cancel versus completion for every waiting promise (ADR-0001);
/// `BackgroundUploads`' lock guards the mutable state.
final class BackgroundUpload {
  let id: String
  /// Identifies the start; its session tasks carry it.
  let snapshotName: String
  /// Never handed to JS: each waiting promise's own operation forwards its cancel here.
  let arbiter = HybridTransferOperation()
  /// Replaced per attempt, so it starts from zero.
  var progress: TransferProgressReporter
  var totalBytes: Int64?
  /// The current attempt's count, to detect the system resending the body.
  var lastSent: Int64 = 0
  /// The throttle can hold back an attempt's last count; it is sent before the next attempt.
  var reportedSent: Int64 = 0
  var waiters: [BackgroundUploadWaiter] = []
  var task: URLSessionTask?
  /// Only until the snapshot is complete.
  var source: FileSystemAccessSnapshot?
  /// True while the snapshot is written or the next attempt's task is being made.
  var isPreparing = false
  /// From a resend after a system cancel until a byte is sent; no second resend meanwhile.
  var awaitsFirstByteAfterRestart = false
  /// Test seam: called once a system cancel is handled or the upload ends.
  var systemCancelObservers: [() -> Void] = []

  init(id: String, snapshotName: String, totalBytes: Int64?, progress: TransferProgressReporter) {
    self.id = id
    self.snapshotName = snapshotName
    self.totalBytes = totalBytes
    self.progress = progress
  }
}
