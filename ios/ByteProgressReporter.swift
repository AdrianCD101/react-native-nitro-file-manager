import Foundation

/// Request-worker-owned byte counter. Updates are at least 100 ms apart on the monotonic
/// uptime clock, except the first and the final one. Nitro schedules void callbacks on JS.
final class ByteProgressReporter {
  private static let throttle: TimeInterval = 0.1

  private let notify: (ByteProgress) -> Void
  private var total: Double?
  private var bytes = 0.0
  private var last: TimeInterval?

  init(notify: @escaping (ByteProgress) -> Void) { self.notify = notify }

  /// Before the first byte: the opened source's size or a folder copy's total; nil if unknown.
  func start(total: Int?) { self.total = total.map(Double.init) }

  func advance(by count: Int) {
    bytes += Double(count)
    let now = ProcessInfo.processInfo.systemUptime
    if let last, now - last < Self.throttle { return }
    last = now
    emit()
  }

  /// Any known total is set to the bytes actually read.
  func finish() -> ByteProgress {
    ByteProgress(bytesDone: bytes, totalBytes: total.map { _ in bytes })
  }

  private func emit() { notify(ByteProgress(bytesDone: bytes, totalBytes: total)) }
}
