import Foundation

/// Promises hold it weakly: once the root's JS runtime ends, nothing can receive their outcome.
final class NetworkRuntimeLifetime: @unchecked Sendable {
  private let lock = NSLock()
  private var active = true

  var isActive: Bool {
    lock.lock()
    defer { lock.unlock() }
    return active
  }

  func invalidate() {
    lock.lock()
    active = false
    lock.unlock()
  }
}
