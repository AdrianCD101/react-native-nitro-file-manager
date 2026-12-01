import Foundation

/// Process-wide hold read by share preparation at its test stages. Inert
/// until armed by `HybridSharingTestHooks`. There is one hold at a time; the
/// condition guards only the hold values and is never held over I/O. A parked
/// worker waits on the condition, which releases the lock while it waits.
final class SharingTestSeams: @unchecked Sendable {
  static let shared = SharingTestSeams()
  private let condition = NSCondition()
  private var armedStage: ShareHoldStage?
  private var armedTimeout: TimeInterval = 0
  private var status = ShareHoldStatus(state: .idle, stage: nil, batchId: nil)
  private var releasesOnPresentation = false
  private var releasesOnBackground = false
  private var simulatesBackground = false

  var current: ShareHoldStatus {
    condition.lock(); defer { condition.unlock() }
    return status
  }

  var releaseOnNextPresentationArmed: Bool {
    condition.lock(); defer { condition.unlock() }
    return releasesOnPresentation
  }

  var releaseOnBackgroundArmed: Bool {
    condition.lock(); defer { condition.unlock() }
    return releasesOnBackground
  }

  /// Whether `SharingTestHooks.simulateBackground()` is in effect. Read by
  /// `SharingHostLifecycle`, set and cleared only through it and `reset()`.
  var backgroundSimulated: Bool {
    condition.lock(); defer { condition.unlock() }
    return simulatesBackground
  }

  /// The held share continues once the app goes to the background.
  func releaseOnBackground() throws {
    condition.lock(); defer { condition.unlock() }
    guard status.state == .held else {
      throw FileSystemError(.invalidArgument, "No share is held; releaseHoldOnBackground needs a held share")
    }
    releasesOnBackground = true
  }

  /// Main-only, from `SharingHostLifecycle` when the app went to the background, really or
  /// simulated. Fires a pending `releaseOnBackground`.
  func appEnteredBackground() {
    condition.lock(); defer { condition.unlock() }
    guard releasesOnBackground else { return }
    releasesOnBackground = false
    guard status.state == .held else { return }
    releasesOnPresentation = false
    status = ShareHoldStatus(state: .released, stage: status.stage, batchId: status.batchId)
    condition.broadcast()
  }

  /// Returns whether this call started the simulation.
  func beginSimulatedBackground() -> Bool {
    condition.lock(); defer { condition.unlock() }
    let started = !simulatesBackground
    simulatesBackground = true
    return started
  }

  /// Returns whether a simulation was in effect.
  func endSimulatedBackground() -> Bool {
    condition.lock(); defer { condition.unlock() }
    let ended = simulatesBackground
    simulatesBackground = false
    return ended
  }

  /// The held share continues once another batch's presentation is accepted.
  func releaseOnNextPresentation() throws {
    condition.lock(); defer { condition.unlock() }
    guard status.state == .held else {
      throw FileSystemError(.invalidArgument, "No share is held; releaseHoldOnNextPresentation needs a held share")
    }
    releasesOnPresentation = true
  }

  /// Main-only, when the platform accepted `batch`'s sheet. Fires a pending
  /// `releaseOnNextPresentation` for a share parked on another batch.
  func presentationAccepted(batch: String) {
    condition.lock(); defer { condition.unlock() }
    guard releasesOnPresentation, status.state == .held, status.batchId != batch else { return }
    releasesOnPresentation = false
    releasesOnBackground = false
    status = ShareHoldStatus(state: .released, stage: status.stage, batchId: status.batchId)
    condition.broadcast()
  }

  func arm(_ stage: ShareHoldStage, timeout: TimeInterval) throws {
    condition.lock(); defer { condition.unlock() }
    guard status.state != .armed, status.state != .held else {
      throw FileSystemError(.invalidArgument, "A share hold is already armed or held; release it first")
    }
    armedStage = stage
    armedTimeout = timeout
    status = ShareHoldStatus(state: .armed, stage: stage, batchId: nil)
    condition.broadcast()
  }

  /// Worker-only. Parks the calling share when the hold is armed for `stage`,
  /// until released. Throws `ioError` when the armed timeout passes first.
  func pass(_ stage: ShareHoldStage, batch: String) throws {
    condition.lock(); defer { condition.unlock() }
    guard armedStage == stage else { return }
    armedStage = nil
    status = ShareHoldStatus(state: .held, stage: stage, batchId: batch)
    condition.broadcast()
    let deadline = Date(timeIntervalSinceNow: armedTimeout)
    while status.state == .held {
      if !condition.wait(until: deadline), status.state == .held {
        status = ShareHoldStatus(state: .timedOut, stage: stage, batchId: batch)
        releasesOnPresentation = false
        releasesOnBackground = false
        condition.broadcast()
        throw FileSystemError(.ioError, "SharingTestHooks hold timed out; release it in a finally block")
      }
    }
  }

  /// Blocks the calling (non-worker) thread until a share is parked.
  func awaitHeld(timeout: TimeInterval) throws -> ShareHoldStatus {
    condition.lock(); defer { condition.unlock() }
    let deadline = Date(timeIntervalSinceNow: timeout)
    while status.state == .armed {
      if !condition.wait(until: deadline), status.state == .armed {
        throw FileSystemError(.ioError, "No share reached the armed hold in time")
      }
    }
    guard status.state == .held else {
      throw FileSystemError(.invalidArgument, "No share hold is armed or held")
    }
    return status
  }

  func release() {
    condition.lock(); defer { condition.unlock() }
    releasesOnPresentation = false
    releasesOnBackground = false
    switch status.state {
    case .held: status = ShareHoldStatus(state: .released, stage: status.stage, batchId: status.batchId)
    case .armed:
      armedStage = nil
      status = ShareHoldStatus(state: .idle, stage: nil, batchId: nil)
    default: return
    }
    condition.broadcast()
  }

  func reset() {
    condition.lock(); defer { condition.unlock() }
    armedStage = nil
    releasesOnPresentation = false
    releasesOnBackground = false
    simulatesBackground = false
    // A parked worker sees a non-held state and continues.
    status = ShareHoldStatus(state: .idle, stage: nil, batchId: nil)
    condition.broadcast()
  }
}
