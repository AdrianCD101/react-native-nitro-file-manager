import Foundation

/// JS arms the next copy's fault; the copy worker owns it once claimed.
final class CopyCleanupFaultSeam: @unchecked Sendable {
  static let shared = CopyCleanupFaultSeam()
  private let lock = NSLock()
  private var armed = false

  func arm() {
    lock.lock()
    armed = true
    lock.unlock()
  }

  func reset() {
    lock.lock()
    armed = false
    lock.unlock()
  }

  func take() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    let fault = armed
    armed = false
    return fault
  }
}
