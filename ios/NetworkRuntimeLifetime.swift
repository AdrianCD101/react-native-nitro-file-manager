import Foundation

/// Owned by one `HybridNetwork`. A promise waiting on a background download holds it weakly:
/// once the root's JS runtime has ended, nothing can receive that promise's outcome.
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
