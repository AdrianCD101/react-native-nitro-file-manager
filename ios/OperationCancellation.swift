import Foundation

/// JS cancellation and the worker's begin/commit share only this short lock; never I/O.
/// Cancel and commit make one terminal choice, except that `commitCompleted()` lets a rename
/// that already happened win over a cancel that arrived while it ran.
final class OperationCancellation: @unchecked Sendable {
  private let lock = NSLock()
  private let subject: String
  private var started = false
  private var state = OperationState.active

  init(subject: String) { self.subject = subject }

  /// Cancels unless the operation already ended.
  /// - Returns: Whether this cancel won.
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

  /// Commits work that has already finished and could not be stopped once it started, such as a
  /// rename. A cancel that arrived while that work ran is too late, so this commit wins over it.
  func commitCompleted() {
    lock.lock()
    defer { lock.unlock() }
    state = .committed
  }

  /// Called only while the lock is held.
  private func requireNotCancelled() throws {
    if state == .cancelled { throw FileSystemError(.cancelled, "\(subject.capitalized) was cancelled") }
  }
}
