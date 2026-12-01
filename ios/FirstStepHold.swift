import Foundation

/// A first-chunk barrier shared between the test runtime and one request worker.
final class FirstStepHold: @unchecked Sendable {
  private let condition = NSCondition()
  private let subject: String
  private let onFinish: (FirstStepHold) -> Void
  private let timeout: TimeInterval
  private var state = FirstStepHoldState.armed
  private var deadline: Date?

  init(timeoutMs: Double, subject: String, onFinish: @escaping (FirstStepHold) -> Void) {
    timeout = timeoutMs / 1000
    self.subject = subject
    self.onFinish = onFinish
  }

  var isFinished: Bool {
    condition.lock()
    defer { condition.unlock() }
    return state == .released || state == .timedOut
  }

  func claim() -> Bool {
    condition.lock()
    defer { condition.unlock() }
    guard state == .armed else { return false }
    state = .claimed
    return true
  }

  /// Waits on the test-hook queue, with a deadline independent of the request's hold.
  func awaitArrival(timeout: TimeInterval) throws {
    condition.lock()
    defer { condition.unlock() }
    let arrivalDeadline = Date(timeIntervalSinceNow: timeout)
    while state == .armed || state == .claimed {
      if !condition.wait(until: arrivalDeadline), state == .armed || state == .claimed {
        throw FileSystemError(.ioError, "No \(subject) reached the armed hold in time")
      }
    }
    // A request that parked has arrived, even if it was released or timed out before this waiter woke.
    guard state == .held || deadline != nil else { throw FileSystemError(.invalidArgument, "No \(subject) hold is armed or held") }
  }

  func park() throws {
    if !waitForRelease() { throw FileSystemError(.ioError, "\(subject.capitalized) hold timed out") }
  }

  /// Waits for release. Returns false on timeout so a move can finish an irreversible mutation.
  func waitForRelease() -> Bool {
    condition.lock()
    defer {
      condition.unlock()
      onFinish(self)
    }
    guard state == .claimed else { return true }
    let holdDeadline = Date(timeIntervalSinceNow: timeout)
    deadline = holdDeadline
    state = .held
    condition.broadcast()
    while state == .held {
      if !condition.wait(until: holdDeadline), state == .held {
        state = .timedOut
        condition.broadcast()
      }
    }
    return state != .timedOut
  }

  func release() {
    _ = releaseAndCheckParked()
  }

  /// Returns true only when this call released a worker before its deadline.
  func releaseAndCheckParked() -> Bool {
    condition.lock()
    defer { condition.unlock() }
    guard state != .released, state != .timedOut else { return false }
    let wasParked = state == .held
    // An expired parked hold cannot become successful through a late release.
    if let deadline, Date() >= deadline { state = .timedOut }
    else { state = .released }
    condition.broadcast()
    return wasParked && state == .released
  }
}
