import Foundation

/// URI-targeted read hold. Records access presence but never owns a snapshot or lease itself.
/// Only worker reads wait; hook observation uses a separate queue so forget can finish while held.
final class SnapshotReadHoldSeams: @unchecked Sendable {
  static let shared = SnapshotReadHoldSeams()
  private let condition = NSCondition()
  private var target: String?
  private var timeout: TimeInterval = 0
  private var generation = 0
  private var state: PickHoldState = .idle
  private var retainedAccess = false
  private var presenter: PickerCoordinationPresenter?

  /// Cheap, synchronized observation of the current hold.
  var current: PickHoldState {
    condition.lock(); defer { condition.unlock() }
    return state
  }

  /// Arm one read; a new generation cannot recapture a previously released worker.
  func arm(_ url: URL, timeout: TimeInterval) throws {
    let presenter = PickerCoordinationPresenter(url: url) { [weak self] in
      self?.passCoordinatedAccess(url)
    }
    condition.lock()
    guard state != .armed, state != .held else {
      condition.unlock()
      throw FileSystemError(.invalidArgument, "A snapshot read hold is already armed or held")
    }
    generation += 1
    target = url.absoluteString
    self.timeout = timeout
    retainedAccess = false
    state = .armed
    self.presenter = presenter
    condition.broadcast()
    condition.unlock()
    NSFileCoordinator.addFilePresenter(presenter)
  }

  /// Called inside the captured read's access lifetime, never on main or metadata paths.
  func pass(_ url: URL, retainingAccess: Bool) throws {
    condition.lock(); defer { condition.unlock() }
    guard state == .armed, target == url.absoluteString else { return }
    let owner = generation
    target = nil
    retainedAccess = retainingAccess
    state = .held
    condition.broadcast()
    let deadline = Date(timeIntervalSinceNow: timeout)
    while generation == owner, state == .held {
      if !condition.wait(until: deadline), generation == owner, state == .held {
        state = .timedOut
        condition.broadcast()
        throw FileSystemError(.ioError, "Snapshot read hold timed out; release it in finally")
      }
    }
  }

  /// Called by the controlled presenter when a real NSFileCoordinator read is
  /// waiting for access. This is separate from `pass`, which parks ordinary
  /// whole-file reads after their access snapshot is retained.
  private func passCoordinatedAccess(_ url: URL) {
    condition.lock()
    guard state == .armed, target == url.absoluteString else {
      condition.unlock()
      return
    }
    let owner = generation
    target = nil
    state = .held
    condition.broadcast()
    let deadline = Date(timeIntervalSinceNow: timeout)
    while generation == owner, state == .held {
      if !condition.wait(until: deadline), generation == owner, state == .held {
        state = .timedOut
        condition.broadcast()
        break
      }
    }
    condition.unlock()
  }

  /// Observe a parked read from the test-hook queue; false is a sandbox control, not failure.
  func awaitHeld(timeout: TimeInterval) throws -> Bool {
    condition.lock(); defer { condition.unlock() }
    let owner = generation
    let deadline = Date(timeIntervalSinceNow: timeout)
    while generation == owner, state == .armed {
      if !condition.wait(until: deadline), generation == owner, state == .armed {
        throw FileSystemError(.ioError, "No snapshot read reached the hold in time")
      }
    }
    guard generation == owner, state == .held else {
      throw FileSystemError(.invalidArgument, "No snapshot read is armed or held")
    }
    return retainedAccess
  }

  /// Continue a parked read, or disarm a read that never reached the hold.
  func release() {
    condition.lock()
    let presenter = self.presenter
    self.presenter = nil
    if state == .held { state = .released }
    else if state == .armed { target = nil; state = .idle }
    condition.broadcast()
    condition.unlock()
    if let presenter { NSFileCoordinator.removeFilePresenter(presenter) }
  }

  /// Reset also releases any worker and invalidates observers of the old generation.
  func reset() {
    condition.lock()
    let presenter = self.presenter
    self.presenter = nil
    generation += 1
    target = nil
    state = .idle
    retainedAccess = false
    condition.broadcast()
    condition.unlock()
    if let presenter { NSFileCoordinator.removeFilePresenter(presenter) }
  }
}
