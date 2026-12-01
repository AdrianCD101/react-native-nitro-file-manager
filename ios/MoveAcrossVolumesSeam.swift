import Foundation

/// JS arms the next move's cross-volume fault; the next `file://` rename attempt claims it.
final class MoveAcrossVolumesSeam: @unchecked Sendable {
  static let shared = MoveAcrossVolumesSeam()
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
