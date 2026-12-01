import Foundation

/// The process-wide scoped-work holds that `HybridPickerTestHooks` arms. Each is independent
/// of the other, of the snapshot-read hold and of the pick hold.
enum ScopedHoldSeams {
  /// `Directory.list()`, keyed by the listed directory.
  static let directoryList = ScopedHoldSeam<Bool>(work: "directory list")

  /// File and Directory `copy`, `move` and `rename`, keyed by the source entry.
  static let relocation = ScopedHoldSeam<RelocationHoldAccess>(work: "relocation")
}
