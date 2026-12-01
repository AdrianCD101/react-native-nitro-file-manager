import Foundation

/// One-shot, path-targeted hold for one kind of scoped work, such as a directory list or a
/// relocation. It records only the access facts the parked work reports, never a snapshot or
/// lease, so it cannot supply the retention a test observes. Only the worker waits; observers
/// wait on the test-hook queue, so `forget` can finish while the work is parked.
final class ScopedHoldSeam<Access>: @unchecked Sendable {
  private let work: String
  private let condition = NSCondition()
  private var target: String?
  private var timeout: TimeInterval = 0
  private var generation = 0
  private var state: PickHoldState = .idle
  private var access: Access?

  /// `work` names the held operation in error messages, such as "directory list".
  init(work: String) {
    self.work = work
  }

  /// Cheap, synchronized observation of the current hold.
  var current: PickHoldState {
    condition.lock(); defer { condition.unlock() }
    return state
  }

  /// Arm the next pass for `url`; a new generation cannot recapture a previously released worker.
  func arm(_ url: URL, timeout: TimeInterval) throws {
    let key = FileSystemPath.key(url)
    condition.lock(); defer { condition.unlock() }
    guard state != .armed, state != .held else {
      throw FileSystemError(.invalidArgument, "A \(work) hold is already armed or held")
    }
    generation += 1
    target = key
    self.timeout = timeout
    access = nil
    state = .armed
    condition.broadcast()
  }

  /// Called by the worker inside its retained access, before the work's I/O. Unarmed, it only
  /// reads the state: the path key and `access` are evaluated only while armed.
  func pass(_ url: URL, access: @autoclosure () -> Access) throws {
    guard current == .armed else { return }
    let key = FileSystemPath.key(url)
    condition.lock(); defer { condition.unlock() }
    guard state == .armed, target == key else { return }
    let owner = generation
    target = nil
    self.access = access()
    state = .held
    condition.broadcast()
    let deadline = Date(timeIntervalSinceNow: timeout)
    while generation == owner, state == .held {
      if !condition.wait(until: deadline), generation == owner, state == .held {
        state = .timedOut
        condition.broadcast()
        throw FileSystemError(.ioError, "The \(work) hold timed out; release it in finally")
      }
    }
  }

  /// Observe the parked work from the test-hook queue and return the access it reported.
  func awaitHeld(timeout: TimeInterval) throws -> Access {
    condition.lock(); defer { condition.unlock() }
    let owner = generation
    let deadline = Date(timeIntervalSinceNow: timeout)
    while generation == owner, state == .armed {
      if !condition.wait(until: deadline), generation == owner, state == .armed {
        throw FileSystemError(.ioError, "No \(work) reached the hold in time")
      }
    }
    guard generation == owner, state == .held, let access else {
      throw FileSystemError(.invalidArgument, "No \(work) is armed or held")
    }
    return access
  }

  /// Continue the parked work, or disarm a hold that was never reached.
  func release() {
    condition.lock(); defer { condition.unlock() }
    if state == .held { state = .released }
    else if state == .armed { target = nil; state = .idle }
    condition.broadcast()
  }

  /// Reset also releases any worker and invalidates observers of the old generation.
  func reset() {
    condition.lock(); defer { condition.unlock() }
    generation += 1
    target = nil
    state = .idle
    access = nil
    condition.broadcast()
  }
}
