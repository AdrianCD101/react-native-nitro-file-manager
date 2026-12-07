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

  /// The size of the source as opened, or a folder copy's walked total, before its first byte;
  /// nil when unknown.
  func start(total: Int?) { self.total = total.map(Double.init) }

  func advance(by count: Int) {
    bytes += Double(count)
    let now = ProcessInfo.processInfo.systemUptime
    if let last, now - last < Self.throttle { return }
    last = now
    emit()
  }

  /// The completion count, with any known total set to the actual number of bytes read.
  func finish() -> ByteProgress {
    ByteProgress(bytesDone: bytes, totalBytes: total.map { _ in bytes })
  }

  private func emit() { notify(ByteProgress(bytesDone: bytes, totalBytes: total)) }
}
