import Darwin
import Foundation

/// Process-wide test seams read by the picker at its chooser, scope, and
/// import-write boundaries. Everything is one-shot and inert until armed by
/// `HybridPickerTestHooks`. The lock guards only the armed values and counters;
/// it is never held over I/O.
final class PickerTestSeams: @unchecked Sendable {
  static let shared = PickerTestSeams()
  private let lock = NSLock()
  private var scriptedSelection: PickerScriptedSelection?
  private var scriptedMediaSelection: [URL]?
  private var lateCallbacks = 0
  private var failingSink = 0
  private(set) var grantsAcquired = 0
  private(set) var grantsReleased = 0
  /// Counter epoch for the current Harness reset. A release keeps its acquisition's epoch.
  private var grantCounterEpoch = 0
  private(set) var sinksOpened = 0
  private(set) var requestsStarted = 0
  private(set) var presentationsStarted = 0
  private var cleanupArmed = false
  private var commitArmed = false
  private var interruptionArmed = false
  private var declineArmed = false
  private var cleanupAttempts = 0
  private var cleanupFailures = 0

  func scriptSelection(_ selection: PickerScriptedSelection) {
    lock.lock(); defer { lock.unlock() }
    scriptedSelection = selection
  }

  /// Consume a chooser substitute, or return nil to present normally.
  func takeScriptedSelection() -> PickerScriptedSelection? {
    lock.lock(); defer { lock.unlock() }
    let selection = scriptedSelection
    scriptedSelection = nil
    return selection
  }

  func scriptMediaSelection(_ urls: [URL]) {
    lock.lock(); defer { lock.unlock() }
    scriptedMediaSelection = urls
  }

  /// Consume a photo picker substitute, or return nil to present normally.
  func takeScriptedMediaSelection() -> [URL]? {
    lock.lock(); defer { lock.unlock() }
    let selection = scriptedMediaSelection
    scriptedMediaSelection = nil
    return selection
  }

  func failWrite(sinkOrdinal: Int) {
    lock.lock(); defer { lock.unlock() }
    failingSink = sinkOrdinal
  }

  /// Called once per destination file the import opens; returns its 1-based ordinal.
  func sinkOpened() -> Int {
    lock.lock(); defer { lock.unlock() }
    sinksOpened += 1
    return sinksOpened
  }

  /// Throws a disk-full error for the armed sink exactly once.
  func beforeWrite(sinkOrdinal: Int) throws {
    lock.lock()
    let armed = failingSink == sinkOrdinal
    if armed { failingSink = 0 }
    lock.unlock()
    if armed { throw FileSystemError.posix("Write picker import", errno: ENOSPC) }
  }

  /// Records a scope start in the current counter epoch and returns that epoch.
  func grantAcquired() -> Int {
    lock.lock(); defer { lock.unlock() }
    grantsAcquired += 1
    return grantCounterEpoch
  }

  /// Counts a release only when its scope was started in the current counter epoch, so a
  /// holder left by an earlier test cannot move this test's counters.
  func grantReleased(acquiredIn epoch: Int) {
    lock.lock(); defer { lock.unlock() }
    if epoch == grantCounterEpoch { grantsReleased += 1 }
  }

  func requestStarted() {
    lock.lock(); defer { lock.unlock() }
    requestsStarted += 1
  }

  func presentationStarted() {
    lock.lock(); defer { lock.unlock() }
    presentationsStarted += 1
  }

  /// Record a selection delegate callback that arrived after its picker released the UI slot.
  func recordLatePickerCallback() { locked { lateCallbacks += 1 } }

  /// Late selection callbacks recorded since the last seam reset.
  var latePickerCallbackCount: Int { locked { lateCallbacks } }

  var importCleanupFailureArmed: Bool { locked { cleanupArmed } }
  var registryCommitFailureArmed: Bool { locked { commitArmed } }
  var registryWriteInterruptionArmed: Bool { locked { interruptionArmed } }
  var presentationDeclineArmed: Bool { locked { declineArmed } }
  var importCleanupAttemptCount: Int { locked { cleanupAttempts } }
  var importCleanupFailureCount: Int { locked { cleanupFailures } }

  func armImportCleanupFailure() { locked { cleanupArmed = true } }
  func armRegistryCommitFailure() { locked { commitArmed = true } }
  func armRegistryWriteInterruption() { locked { interruptionArmed = true } }
  func armPresentationDecline() { locked { declineArmed = true } }

  /// Main, where the chooser would be presented. Returns whether the armed decline fires
  /// here, consuming it.
  func consumePresentationDecline() -> Bool {
    locked { () -> Bool in
      guard declineArmed else { return false }
      declineArmed = false
      return true
    }
  }

  /// Worker-only. Runs one request-owned staging removal, counting it and its failure,
  /// injected or real. An injected failure leaves the staging on disk.
  func cleanup(_ work: () throws -> Void) throws {
    let inject = locked { () -> Bool in
      cleanupAttempts += 1
      guard cleanupArmed else { return false }
      cleanupArmed = false
      cleanupFailures += 1
      return true
    }
    if inject { throw FileSystemError(.ioError, "Injected picker import cleanup failure (PickerTestHooks)") }
    do { try work() } catch {
      locked { cleanupFailures += 1 }
      throw error
    }
  }

  /// Registry queue, before a commit writes anything.
  func registryCommitWillStart() throws {
    let fire = locked { () -> Bool in
      guard commitArmed else { return false }
      commitArmed = false
      return true
    }
    if fire { throw FileSystemError(.ioError, "Injected picker registry commit failure (PickerTestHooks)") }
  }

  /// Registry queue, after the temporary generation is durable and before its rename.
  /// Returns whether the write is interrupted here, leaving the temporary file behind.
  func registryWriteInterrupted() -> Bool {
    locked { () -> Bool in
      guard interruptionArmed else { return false }
      interruptionArmed = false
      return true
    }
  }

  private func locked<T>(_ work: () -> T) -> T {
    lock.lock(); defer { lock.unlock() }
    return work()
  }

  func reset() {
    lock.lock(); defer { lock.unlock() }
    grantCounterEpoch += 1
    scriptedSelection = nil
    scriptedMediaSelection = nil
    lateCallbacks = 0
    failingSink = 0
    grantsAcquired = 0
    grantsReleased = 0
    sinksOpened = 0
    requestsStarted = 0
    presentationsStarted = 0
    cleanupArmed = false
    commitArmed = false
    interruptionArmed = false
    declineArmed = false
    cleanupAttempts = 0
    cleanupFailures = 0
  }
}
