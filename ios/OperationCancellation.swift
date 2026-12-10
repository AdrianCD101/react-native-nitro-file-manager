import Foundation

/// A short lock, never over I/O. Cancel and commit make one terminal choice, but
/// `commitCompleted()` lets a rename that already happened beat a cancel that arrived meanwhile.
final class OperationCancellation: @unchecked Sendable {
  private let lock = NSLock()
  private let subject: String
  private var started = false
  private var state = OperationState.active

  init(subject: String) { self.subject = subject }

  /// Returns whether this cancel won.
  @discardableResult
  func cancel() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard state == .active else { return false }
    state = .cancelled
    return true
  }

  func begin() throws {
    lock.lock()
    defer { lock.unlock() }
    guard !started else { throw FileSystemError(.invalidArgument, "A \(subject) operation can only be used once") }
    started = true
    try requireNotCancelled()
  }

  func requireActive() throws {
    lock.lock()
    defer { lock.unlock() }
    try requireNotCancelled()
  }

  func commit() throws {
    lock.lock()
    defer { lock.unlock() }
    try requireNotCancelled()
    guard state == .active else { throw FileSystemError(.invalidArgument, "\(subject.capitalized) already completed") }
    state = .committed
  }

  /// For unstoppable finished work such as a rename: a cancel that arrived meanwhile is too late.
  func commitCompleted() {
    lock.lock()
    defer { lock.unlock() }
    state = .committed
  }

  /// Lock held.
  private func requireNotCancelled() throws {
    if state == .cancelled { throw FileSystemError(.cancelled, "\(subject.capitalized) was cancelled") }
  }
}
