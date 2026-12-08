import Foundation

/// Test-only, process-wide one-shot faults for share preparation, cleanup and the
/// retention sweep, plus cleanup and share-presentation counters. Faults are inert until armed.
/// Workers consume arms, main counts presentation attempts, and JS arms and reads.
/// The lock guards only these values and is never held over I/O or presentation.
final class SharingFaultSeams: @unchecked Sendable {
  static let shared = SharingFaultSeams()
  private let lock = NSLock()
  private var copyIndex: Int?
  private var estimateExcess = 0.0
  private var cleanupArmed = false
  private var sweepArmed = false
  private var attempts = 0
  private var failures = 0
  private var presentationAttempts = 0
  private var openAttempts = 0
  private var recorded: SharePresentation?
  // Off until the test hooks turn it on, so an app without them keeps nothing it shares.
  private var recording = false
  private var declineArmed = false
  private var openInFailureArmed = false
  private var activityFailureArmed = false
  // Gauges of live native state. `reset()` never zeroes them: a leak must stay visible.
  private var operations = 0
  private var openSessions = 0
  private var openLeases = 0

  var copyFailureArmed: Bool { locked { copyIndex != nil } }
  var cleanupFailureArmed: Bool { locked { cleanupArmed } }
  var sweepFailureArmed: Bool { locked { sweepArmed } }
  var cleanupAttempts: Int { locked { attempts } }
  var cleanupFailures: Int { locked { failures } }
  var sharePresentationAttempts: Int { locked { presentationAttempts } }
  var openInPresentationAttempts: Int { locked { openAttempts } }
  var lastPresentation: SharePresentation? { locked { recorded } }
  /// Whether presentations are kept for `lastPresentation`. Turning it off drops the one kept.
  var recordsPresentations: Bool {
    get { locked { recording } }
    set {
      locked {
        recording = newValue
        if !newValue { recorded = nil }
      }
    }
  }
  var presentationDeclineArmed: Bool { locked { declineArmed } }
  var openInPresentationFailureArmed: Bool { locked { openInFailureArmed } }
  var activityCompletionFailureArmed: Bool { locked { activityFailureArmed } }
  var liveOperations: Int { locked { operations } }
  var openInSessionsLive: Int { locked { openSessions } }
  var openInAccessLeases: Int { locked { openLeases } }

  /// Main-only, immediately before asking the system to present a share sheet. Counts the
  /// attempt and records what the library hands the system.
  func shareWillPresent(_ presentation: SharePresentation) {
    locked {
      presentationAttempts += 1
      if recording { recorded = presentation }
    }
  }

  /// Main-only, immediately before asking the system to present the open-in menu.
  func openInWillPresent(_ presentation: SharePresentation) {
    locked {
      openAttempts += 1
      if recording { recorded = presentation }
    }
  }

  func armPresentationDecline() { locked { declineArmed = true } }

  /// Main-only, right after `shareWillPresent`. True once per arm: present nothing.
  func consumePresentationDecline() -> Bool {
    locked {
      defer { declineArmed = false }
      return declineArmed
    }
  }

  func armOpenInPresentationFailure() { locked { openInFailureArmed = true } }

  /// Main-only, right after `openInWillPresent`. True once per arm: act as if the menu was refused.
  func consumeOpenInPresentationFailure() -> Bool {
    locked {
      defer { openInFailureArmed = false }
      return openInFailureArmed
    }
  }

  func armActivityCompletionFailure() { locked { activityFailureArmed = true } }

  /// Main-only, right after `shareWillPresent`. True once per arm: present nothing, then
  /// deliver an erroring activity completion on the accepted path.
  func consumeActivityCompletionFailure() -> Bool {
    locked {
      defer { activityFailureArmed = false }
      return activityFailureArmed
    }
  }

  /// The error the injected activity completion reports. Its domain is neither POSIX nor
  /// Cocoa, like an error a third-party activity or extension reports.
  static func injectedActivityError() -> NSError {
    NSError(domain: "NitroFileManager.SharingTestHooks", code: 1,
      userInfo: [NSLocalizedDescriptionKey: "Injected activity completion failure (SharingTestHooks)"])
  }

  func operationBecameLive() { locked { operations += 1 } }
  func operationEnded() { locked { operations -= 1 } }
  func openInSessionStarted() { locked { openSessions += 1 } }
  func openInSessionEnded() { locked { openSessions -= 1 } }
  func openInLeaseAcquired() { locked { openLeases += 1 } }
  func openInLeaseReleased() { locked { openLeases -= 1 } }

  func armCopyFailure(attachment index: Int) { locked { copyIndex = index } }
  func armEstimateExcess(bytes: Double) { locked { estimateExcess = bytes } }

  /// Worker-only, where a share makes its byte estimate. The armed excess, once, or 0.
  func consumeEstimateExcess() -> Double {
    locked {
      defer { estimateExcess = 0 }
      return estimateExcess
    }
  }
  func armCleanupFailure() { locked { cleanupArmed = true } }
  func armSweepFailure() { locked { sweepArmed = true } }

  /// Worker-only, after an attachment's destination is created and before its first write.
  func attachmentWillWrite(_ index: Int) throws {
    let fire = locked { () -> Bool in
      guard copyIndex == index else { return false }
      copyIndex = nil
      return true
    }
    // Disk-full shaped, through the errno mapping a real write failure takes.
    if fire { throw FileSystemError.posix("Injected share copy failure (SharingTestHooks) at attachment \(index)", errno: ENOSPC) }
  }

  /// Worker-only. Runs one batch cleanup, counting it and its failure, injected or real.
  func cleanup(_ work: () throws -> Void) throws {
    let inject = locked { () -> Bool in
      attempts += 1
      guard cleanupArmed else { return false }
      cleanupArmed = false
      failures += 1
      return true
    }
    if inject { throw FileSystemError(.ioError, "Injected share cleanup failure (SharingTestHooks)") }
    do { try work() } catch {
      locked { failures += 1 }
      throw error
    }
  }

  /// Worker-only, before a retention sweep inspects any batch.
  func sweepWillStart() throws {
    let fire = locked { () -> Bool in
      guard sweepArmed else { return false }
      sweepArmed = false
      return true
    }
    if fire { throw FileSystemError(.ioError, "Injected share-cache sweep failure (SharingTestHooks)") }
  }

  func reset() {
    locked {
      copyIndex = nil
      estimateExcess = 0
      cleanupArmed = false
      sweepArmed = false
      attempts = 0
      failures = 0
      presentationAttempts = 0
      openAttempts = 0
      recorded = nil
      declineArmed = false
      openInFailureArmed = false
      activityFailureArmed = false
    }
  }

  private func locked<T>(_ work: () -> T) -> T {
    lock.lock(); defer { lock.unlock() }
    return work()
  }
}
