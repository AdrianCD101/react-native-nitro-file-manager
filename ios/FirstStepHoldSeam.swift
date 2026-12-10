import Foundation

/// One-shot test inputs cross from the JS runtime to the request worker under a small lock.
final class FirstStepHoldSeam: @unchecked Sendable {
  static let request = FirstStepHoldSeam(subject: "request")
  static let publish = FirstStepHoldSeam(subject: "publish")
  static let transferChunk = FirstStepHoldSeam(subject: "transfer")
  static let transferSettle = FirstStepHoldSeam(subject: "transfer")
  /// Its own seam: a foreground transfer never claims it.
  static let backgroundChunk = FirstStepHoldSeam(subject: "background download")
  static let backgroundSettle = FirstStepHoldSeam(subject: "background download")
  /// Claimed by the attempt that reaches it, not the start, so a restarted attempt can take one.
  static let backgroundUploadChunk = FirstStepHoldSeam(subject: "background upload")
  static let backgroundUploadSettle = FirstStepHoldSeam(subject: "background upload")
  private static let afterRename = FirstStepHoldSeam(subject: "move after rename")
  private static let beforeDestinationRemoval = FirstStepHoldSeam(subject: "move before destination removal")
  private static let duringDestinationRemoval = FirstStepHoldSeam(subject: "move during destination removal")
  private static let duringSourceRemoval = FirstStepHoldSeam(subject: "move during source removal")

  static func move(at stage: MoveHoldStage) -> FirstStepHoldSeam {
    switch stage {
    case .afterRename: return afterRename
    case .beforeDestinationRemoval: return beforeDestinationRemoval
    case .duringDestinationRemoval: return duringDestinationRemoval
    case .duringSourceRemoval: return duringSourceRemoval
    }
  }
  private let subject: String

  private init(subject: String) { self.subject = subject }
  private let lock = NSLock()
  private var hold: FirstStepHold?

  func arm(timeoutMs: Double) throws {
    try validateTimeout(timeoutMs)
    lock.lock()
    defer { lock.unlock() }
    guard hold?.isFinished != false else { throw FileSystemError(.invalidArgument, "A \(subject) hold is already armed") }
    hold = FirstStepHold(timeoutMs: timeoutMs, subject: subject) { [weak self] in self?.clearFinished($0) }
  }

  func takeHold() -> FirstStepHold? {
    lock.lock()
    let current = hold
    lock.unlock()
    return current?.claim() == true ? current : nil
  }

  func awaitArrival(timeoutMs: Double) throws {
    lock.lock()
    let current = hold
    lock.unlock()
    guard let current else { throw FileSystemError(.invalidArgument, "No \(subject) hold is armed") }
    try current.awaitArrival(timeout: timeoutMs / 1000)
  }

  func release() {
    _ = releaseAndCheckParked()
  }

  /// Returns whether it was parked before release.
  func releaseAndCheckParked() -> Bool {
    lock.lock()
    let current = hold
    hold = nil
    lock.unlock()
    return current?.releaseAndCheckParked() == true
  }

  /// Blocks only when armed; a test timeout cannot stop a move from finishing.
  func pauseIfArmed() { _ = takeHold()?.waitForRelease() }

  /// An old worker finishing must never clear a newly armed hold.
  func clearFinished(_ finished: FirstStepHold) {
    lock.lock()
    defer { lock.unlock() }
    if hold === finished, finished.isFinished { hold = nil }
  }

  func validateTimeout(_ timeoutMs: Double) throws {
    guard timeoutMs.isFinite, timeoutMs >= 1, timeoutMs <= Double(Int32.max) else {
      throw FileSystemError(.invalidArgument, "\(subject.capitalized) hold timeout must be a positive finite number of milliseconds")
    }
  }
}
