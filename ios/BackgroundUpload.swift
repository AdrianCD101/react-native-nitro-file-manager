import Foundation

/// What this process knows about one active background upload beyond its stored record: who
/// waits on it, the session task carrying the current attempt, the file the start was given,
/// and the one arbiter that decides cancel versus completion for every promise waiting on it
/// (ADR-0001). `BackgroundUploads`' lock guards the mutable state.
final class BackgroundUpload {
  let id: String
  /// The record's snapshot name: the start this upload is, which its session tasks carry.
  let snapshotName: String
  /// Never handed to JS: each waiting promise's own operation forwards its cancel here.
  let arbiter = HybridTransferOperation()
  /// The progress of the current attempt; each attempt gets a new one, so it starts from zero.
  var progress: TransferProgressReporter
  /// The snapshot's length, the total of every attempt's progress.
  var totalBytes: Int64?
  /// The bytes the current attempt reported sent, to see the system send the body again.
  var lastSent: Int64 = 0
  /// The last count JS was given for the current attempt. The progress throttle can hold back an
  /// attempt's last count; it is given before a new attempt starts again from zero.
  var reportedSent: Int64 = 0
  var waiters: [BackgroundUploadWaiter] = []
  var task: URLSessionTask?
  /// The file the start in this process was given, until the snapshot is complete.
  var source: FileSystemAccessSnapshot?
  /// True while the snapshot is written or the next attempt's task is being made.
  var isPreparing = false
  /// True from the moment the library sends the snapshot again after a system cancel until that
  /// transfer sends a byte. A system cancel in between is not followed by another in this launch.
  var awaitsFirstByteAfterRestart = false
  /// Test seam: called once the library has handled a system cancel of this upload, or the
  /// upload has ended.
  var systemCancelObservers: [() -> Void] = []

  init(id: String, snapshotName: String, totalBytes: Int64?, progress: TransferProgressReporter) {
    self.id = id
    self.snapshotName = snapshotName
    self.totalBytes = totalBytes
    self.progress = progress
  }
}
