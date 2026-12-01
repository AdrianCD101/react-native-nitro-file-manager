import Foundation

/// Test-only, process-wide record of open-in delegate callbacks, in arrival order.
/// Sessions append on the main thread; `HybridSharingTestHooks` reads from the JS thread.
final class OpenInCallbackLog: @unchecked Sendable {
  static let shared = OpenInCallbackLog()
  private let lock = NSLock()
  private var entries: [OpenInCallback] = []

  func record(_ entry: OpenInCallback) {
    lock.lock(); defer { lock.unlock() }
    entries.append(entry)
  }

  var all: [OpenInCallback] {
    lock.lock(); defer { lock.unlock() }
    return entries
  }

  func clear() {
    lock.lock(); defer { lock.unlock() }
    entries.removeAll()
  }
}
