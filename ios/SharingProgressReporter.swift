import Foundation

/// Preparation-worker-owned counters. Nitro schedules void callbacks on JS.
final class SharingProgressReporter {
  private let notify: ((ShareProgress) -> Void)?
  private let total: Double?
  private let count: Int
  private var bytes = 0.0
  private var files = 0
  private var last = 0.0

  init(sources: [SharingSource], notify: ((ShareProgress) -> Void)?) {
    self.notify = notify
    count = sources.count
    let sizes = sources.map { $0.estimatedSize() }
    total = sizes.allSatisfy { $0 != nil } ? sizes.reduce(0) { $0 + ($1 ?? 0) } : nil
  }

  func wrote(_ value: Int) { bytes += Double(value); emit(final: false) }
  func completedFile() { files += 1; emit(final: false) }

  func emit(final: Bool) {
    let now = ProcessInfo.processInfo.systemUptime
    guard final || now - last >= 0.1 else { return }
    last = now
    notify?(ShareProgress(bytesCopied: bytes, totalBytes: total, filesCopied: Double(files), totalFiles: Double(count)))
  }
}
