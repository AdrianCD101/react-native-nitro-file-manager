import Foundation

/// Process-wide pick hold read by the picker at its test stages. Inert until armed
/// by `HybridPickerTestHooks`. There is one hold at a time; the condition guards only
/// the hold values and is never held over I/O or on the main thread while waiting.
/// A parked worker waits on the condition, which releases the lock while it waits.
final class PickerHoldSeams: @unchecked Sendable {
  static let shared = PickerHoldSeams()
  private let condition = NSCondition()
  private var armedStage: PickHoldStage?
  private var armedTimeout: TimeInterval = 0
  private var status = PickHoldStatus(state: .idle, stage: nil)

  var current: PickHoldStatus {
    condition.lock(); defer { condition.unlock() }
    return status
  }

  func arm(_ stage: PickHoldStage, timeout: TimeInterval) throws {
    condition.lock(); defer { condition.unlock() }
    guard status.state != .armed, status.state != .held else {
      throw FileSystemError(.invalidArgument, "A pick hold is already armed or held; release it first")
    }
    armedStage = stage
    armedTimeout = timeout
    status = PickHoldStatus(state: .armed, stage: stage)
    condition.broadcast()
  }

  /// Whether the next pick to reach `stage` would park. Does not claim the hold.
  func isArmed(for stage: PickHoldStage) -> Bool {
    condition.lock(); defer { condition.unlock() }
    return armedStage == stage
  }

  /// Any thread, never blocks. Takes the armed hold for the calling pick when it is armed
  /// for `stage`; the caller must then call `wait(_:)` from a thread that may block.
  func claim(_ stage: PickHoldStage) -> Bool {
    condition.lock(); defer { condition.unlock() }
    guard armedStage == stage else { return false }
    armedStage = nil
    status = PickHoldStatus(state: .held, stage: stage)
    condition.broadcast()
    return true
  }

  /// Blocks the calling (non-main) thread until the claimed hold is released. Throws
  /// `ioError` when the armed timeout passes first. A timeout is a failure, never a pass.
  func wait(_ stage: PickHoldStage) throws {
    condition.lock(); defer { condition.unlock() }
    let deadline = Date(timeIntervalSinceNow: armedTimeout)
    while status.state == .held {
      if !condition.wait(until: deadline), status.state == .held {
        status = PickHoldStatus(state: .timedOut, stage: stage)
        condition.broadcast()
        throw FileSystemError(.ioError, "PickerTestHooks hold timed out; release it in a finally block")
      }
    }
  }

  /// Worker-only. Parks the calling pick when the hold is armed for `stage`, until released.
  func pass(_ stage: PickHoldStage) throws {
    if claim(stage) { try wait(stage) }
  }

  /// Worker-only. Like `pass(_:)`, but an accepted cancellation of `operation` also ends the
  /// wait, as a running copy notices cancellation at its next check (ADR 0021). The hold then
  /// reads `released`.
  func pass(_ stage: PickHoldStage, cancelling operation: HybridPickerOperation) throws {
    guard claim(stage) else { return }
    let unregister = operation.onCancellation { [weak self] in self?.cancelHeld(stage) }
    defer { unregister() }
    try wait(stage)
  }

  private func cancelHeld(_ stage: PickHoldStage) {
    condition.lock(); defer { condition.unlock() }
    guard status.state == .held, status.stage == stage else { return }
    status = PickHoldStatus(state: .released, stage: stage)
    condition.broadcast()
  }

  /// Blocks the calling (non-main) thread until a pick is parked.
  func awaitHeld(timeout: TimeInterval) throws -> PickHoldStatus {
    condition.lock(); defer { condition.unlock() }
    let deadline = Date(timeIntervalSinceNow: timeout)
    while status.state == .armed {
      if !condition.wait(until: deadline), status.state == .armed {
        throw FileSystemError(.ioError, "No pick reached the armed hold in time")
      }
    }
    guard status.state == .held else {
      throw FileSystemError(.invalidArgument, "No pick hold is armed or held")
    }
    return status
  }

  func release() {
    condition.lock(); defer { condition.unlock() }
    switch status.state {
    case .held: status = PickHoldStatus(state: .released, stage: status.stage)
    case .armed:
      armedStage = nil
      status = PickHoldStatus(state: .idle, stage: nil)
    default: return
    }
    condition.broadcast()
  }

  func reset() {
    condition.lock(); defer { condition.unlock() }
    armedStage = nil
    // A parked worker sees a non-held state and continues.
    status = PickHoldStatus(state: .idle, stage: nil)
    condition.broadcast()
  }
}
