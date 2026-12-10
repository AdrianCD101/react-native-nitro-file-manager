/// Both holds are released when the transfer settles, so a failure before one leaves nothing
/// armed for the next transfer. Delegate queue only.
final class TransferHolds {
  private var chunk: FirstStepHold?
  private let settle: FirstStepHold?

  /// A nil seam claims nothing, for a download this process did not start.
  init(chunk: FirstStepHoldSeam? = .transferChunk, settle: FirstStepHoldSeam? = .transferSettle) {
    self.chunk = chunk?.takeHold()
    self.settle = settle?.takeHold()
  }

  /// Parks once, after the first chunk's progress update; a timeout fails it `ioError`.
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
