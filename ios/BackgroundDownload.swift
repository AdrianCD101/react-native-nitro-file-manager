import Foundation

/// What this process knows about one active background download beyond its stored record: who
/// waits on it, the session task carrying it, and the one arbiter that decides cancel versus
/// completion for every promise waiting on it (ADR-0001). `BackgroundDownloads`' lock guards
/// the mutable state; the holds and the progress counter belong to the session's delegate queue.
final class BackgroundDownload {
  let id: String
  /// The record's start, which its session tasks carry.
  let start: String
  /// The test holds the start claimed; a download the system handed back after a relaunch has none.
  let holds: TransferHolds
  /// Never handed to JS: each waiting promise's own operation forwards its cancel here.
  let arbiter = HybridTransferOperation()
  let progress: TransferProgressReporter
  var waiters: [BackgroundDownloadWaiter] = []
  var task: URLSessionDownloadTask?
  /// Whether the progress counter has its total yet.
  var reportsProgress = false
  /// True from the moment the library starts the transfer again until that transfer receives a
  /// byte. A system cancel in between is not followed by another restart in this launch.
  var awaitsFirstByteAfterRestart = false
  /// True once the system's finished file is being put in place. A cancel that wins then leaves
  /// the ending to the placement, which removes what it staged first (ADR-0017).
  var isPlacing = false
  /// Test seam: called once the library has handled a system cancel of this download, or the
  /// download has ended.
  var systemCancelObservers: [() -> Void] = []

  init(id: String, start: String, holds: TransferHolds, notify: @escaping (ByteProgress) -> Void) {
    self.id = id
    self.start = start
    self.holds = holds
    progress = TransferProgressReporter(notify: notify)
  }
}
