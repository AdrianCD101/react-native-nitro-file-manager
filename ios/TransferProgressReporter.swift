import Foundation

/// Delegate queue only. Updates are at least 100 ms apart (uptime clock), except the first and
/// last; a count that would go down is ignored.
final class TransferProgressReporter {
  private static let throttle: TimeInterval = 0.1

  private let notify: (ByteProgress) -> Void
  private var done: Int64 = 0
  private var total: Int64?
  private var last: TimeInterval?

  init(notify: @escaping (ByteProgress) -> Void) { self.notify = notify }

  /// `done` counts bytes already there, such as a partial file's. Reports nothing.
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

  /// Skips the throttle; call only after the commit. A known total becomes the bytes done.
  func finish() {
    if total != nil { total = done }
    emit()
  }

  private func emit() { notify(ByteProgress(bytesDone: Double(done), totalBytes: total.map(Double.init))) }
}
