/// The test holds one transfer claimed as it started. Both are released when it settles, so a
/// transfer that fails before a hold leaves nothing armed for the next one. Used only on the
/// transfer's delegate queue.
final class TransferHolds {
  private var chunk: FirstStepHold?
  private let settle: FirstStepHold?

  /// Claims the holds armed on the two seams: by default those of the next download or upload.
  /// A nil seam claims nothing, for a download this process did not start.
  init(chunk: FirstStepHoldSeam? = .transferChunk, settle: FirstStepHoldSeam? = .transferSettle) {
    self.chunk = chunk?.takeHold()
    self.settle = settle?.takeHold()
  }

  /// Parks once, after the first chunk and its progress update. A timeout fails the transfer `ioError`.
  func afterChunk() throws {
    let current = chunk
    chunk = nil
    try current?.park()
  }

  /// Parks after the commit. A timeout there cannot fail a transfer that has already finished.
  func beforeSettle() {
    try? settle?.park()
  }

  func release() {
    chunk?.release()
    settle?.release()
  }
}
