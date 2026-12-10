import Foundation

/// Records only the access facts parked work reports, never a snapshot or lease, so it cannot
/// supply retention a test observes. Observers wait on the test-hook queue, so `forget` can run.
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

  var current: PickHoldState {
    condition.lock(); defer { condition.unlock() }
    return state
  }

  /// A new generation cannot recapture a previously released worker.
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

  /// Worker, inside its retained access; unarmed, it evaluates neither the path key nor `access`.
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

  /// Test-hook queue only.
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

  func release() {
    condition.lock(); defer { condition.unlock() }
    if state == .held { state = .released }
    else if state == .armed { target = nil; state = .idle }
    condition.broadcast()
  }

  /// Also releases any worker and invalidates observers of the old generation.
  func reset() {
    condition.lock(); defer { condition.unlock() }
    generation += 1
    target = nil
    state = .idle
    access = nil
    condition.broadcast()
  }
}
