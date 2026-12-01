import Foundation

/// Transfer-owned byte counter with absolute counts, used only on the transfer's delegate queue.
/// Updates are at least 100 ms apart on the monotonic uptime clock, except the first and the
/// final one; a count that would go down is ignored.
final class TransferProgressReporter {
  private static let throttle: TimeInterval = 0.1

  private let notify: (ByteProgress) -> Void
  private var done: Int64 = 0
  private var total: Int64?
  private var last: TimeInterval?

  init(notify: @escaping (ByteProgress) -> Void) { self.notify = notify }

  /// The bytes already done, such as a partial file's, and the whole length when known. Reports nothing.
  func start(done: Int64, total: Int64?) {
    self.done = done
    self.total = total
  }

  func update(done: Int64) {
    guard done >= self.done else { return }
    self.done = done
    let now = ProcessInfo.processInfo.systemUptime
    if let last, now - last < Self.throttle { return }
    last = now
    emit()
  }

  /// Skips the throttle. Call only once the transfer has committed. A known total becomes the bytes done.
  func finish() {
    if total != nil { total = done }
    emit()
  }

  private func emit() { notify(ByteProgress(bytesDone: Double(done), totalBytes: total.map(Double.init))) }
}
