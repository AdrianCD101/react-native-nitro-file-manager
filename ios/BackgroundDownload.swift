import Foundation

/// One arbiter decides cancel versus completion for every waiting promise (ADR-0001). The lock
/// of `BackgroundDownloads` guards the state; holds and progress belong to the delegate queue.
final class BackgroundDownload {
  let id: String
  /// Identifies the start; its session tasks carry it.
  let start: String
  /// A download the system handed back after a relaunch has none.
  let holds: TransferHolds
  /// Never handed to JS: each waiting promise's own operation forwards its cancel here.
  let arbiter = HybridTransferOperation()
  let progress: TransferProgressReporter
  var waiters: [BackgroundDownloadWaiter] = []
  var task: URLSessionDownloadTask?
  /// Whether the progress counter has its total yet.
  var reportsProgress = false
  /// From a restart until a byte arrives; a system cancel meanwhile is not restarted again.
  var awaitsFirstByteAfterRestart = false
  /// A cancel that wins while placing leaves the ending to the placement (ADR-0017).
  var isPlacing = false
  /// Test seam: called once a system cancel is handled or the download ends.
  var systemCancelObservers: [() -> Void] = []

  init(id: String, start: String, holds: TransferHolds, notify: @escaping (ByteProgress) -> Void) {
    self.id = id
    self.start = start
    self.holds = holds
    progress = TransferProgressReporter(notify: notify)
  }
}
