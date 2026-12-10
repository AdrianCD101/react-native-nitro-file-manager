import Foundation

/// Armed by `HybridPickerTestHooks`; each is independent of every other hold.
enum ScopedHoldSeams {
  /// `Directory.list()`, keyed by the listed directory.
  static let directoryList = ScopedHoldSeam<Bool>(work: "directory list")

  /// File and Directory `copy`, `move` and `rename`, keyed by the source entry.
  static let relocation = ScopedHoldSeam<RelocationHoldAccess>(work: "relocation")
}
