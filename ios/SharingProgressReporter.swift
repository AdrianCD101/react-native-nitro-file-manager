import Foundation

/// Preparation-worker-owned counters. Nitro schedules void callbacks on JS.
final class SharingProgressReporter {
  private let notify: ((ShareProgress) -> Void)?
  private var total: Double?
  private let count: Int
  private var bytes = 0.0
  private var files = 0
  private var last = 0.0

  init(sources: [SharingSource], notify: ((ShareProgress) -> Void)?) {
    self.notify = notify
    count = sources.count
    let sizes = sources.map { $0.estimatedSize() }
    let excess = SharingFaultSeams.shared.consumeEstimateExcess()
    total = sizes.allSatisfy { $0 != nil } ? sizes.reduce(0) { $0 + ($1 ?? 0) } + excess : nil
  }

  func wrote(_ value: Int) { bytes += Double(value); emit(final: false) }
  func completedFile() { files += 1; emit(final: false) }

  /// `final` skips the throttle and, as `ByteProgressReporter.finish()` does, makes a known total
  /// the bytes actually copied, so a source that changed size still ends with the two equal.
  func emit(final: Bool) {
    let now = ProcessInfo.processInfo.systemUptime
    guard final || now - last >= 0.1 else { return }
    last = now
    if final, total != nil { total = bytes }
    notify?(ShareProgress(filesDone: Double(files), totalFiles: Double(count), bytesDone: bytes, totalBytes: total))
  }
}
