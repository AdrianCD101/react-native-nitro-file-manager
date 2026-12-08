import Foundation
import NitroModules

/// Test-only root for the share preparation hold and share-cache inspection.
final class HybridSharingTestHooks: HybridSharingTestHooksSpec {
  private static let queue = DispatchQueue(label: "nitro.sharing.test-hooks", qos: .userInitiated, attributes: .concurrent)

  override init() {
    super.init()
    // Recording starts with the hooks; an app without them never keeps what it shares.
    Self.setRecording(true)
  }

  // A runtime teardown must never leave a share parked until its timeout.
  deinit { Self.resetSeams() }
  func dispose() { Self.resetSeams() }

  var holdStatus: ShareHoldStatus { SharingTestSeams.shared.current }
  var releaseOnNextPresentationArmed: Bool { SharingTestSeams.shared.releaseOnNextPresentationArmed }
  var releaseOnBackgroundArmed: Bool { SharingTestSeams.shared.releaseOnBackgroundArmed }
  var backgroundSimulated: Bool { SharingTestSeams.shared.backgroundSimulated }
  var shareCopyFailureArmed: Bool { SharingFaultSeams.shared.copyFailureArmed }
  var shareCleanupFailureArmed: Bool { SharingFaultSeams.shared.cleanupFailureArmed }
  var shareCleanupAttempts: Double { Double(SharingFaultSeams.shared.cleanupAttempts) }
  var shareCleanupFailures: Double { Double(SharingFaultSeams.shared.cleanupFailures) }
  var sharePresentationAttempts: Double { Double(SharingFaultSeams.shared.sharePresentationAttempts) }
  var openInPresentationAttempts: Double { Double(SharingFaultSeams.shared.openInPresentationAttempts) }
  var liveOperations: Double { Double(SharingFaultSeams.shared.liveOperations) }
  var openInSessionsLive: Double { Double(SharingFaultSeams.shared.openInSessionsLive) }
  var openInAccessLeases: Double { Double(SharingFaultSeams.shared.openInAccessLeases) }
  var lastSharePresentation: SharePresentation? { SharingFaultSeams.shared.lastPresentation }
  var recordsPresentations: Bool {
    get { SharingFaultSeams.shared.recordsPresentations }
    set { Self.setRecording(newValue) }
  }
  var sharePresentationDeclineArmed: Bool { SharingFaultSeams.shared.presentationDeclineArmed }
  var shareTargetScripted: Bool { false }
  var openInPresentationFailureArmed: Bool { SharingFaultSeams.shared.openInPresentationFailureArmed }
  var activityCompletionFailureArmed: Bool { SharingFaultSeams.shared.activityCompletionFailureArmed }
  var sweepFailureArmed: Bool { SharingFaultSeams.shared.sweepFailureArmed }

  var stagingDirectory: String {
    let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    return cache.resolvingSymlinksInPath().appendingPathComponent("nfm-sharing-v1", isDirectory: true).absoluteString
  }

  func holdNextShare(stage: ShareHoldStage, timeoutMs: Double) throws {
    try SharingTestSeams.shared.arm(stage, timeout: try Self.seconds(timeoutMs))
  }

  func awaitHold(timeoutMs: Double) throws -> Promise<ShareHoldStatus> {
    let timeout = try Self.seconds(timeoutMs)
    return Promise.parallel(Self.queue) { try SharingTestSeams.shared.awaitHeld(timeout: timeout) }
  }

  func releaseHold() throws { SharingTestSeams.shared.release() }

  func releaseHoldOnNextPresentation() throws { try SharingTestSeams.shared.releaseOnNextPresentation() }

  func releaseHoldOnBackground() throws {
    // Observe first, so a background that follows the arm is never missed.
    SharingHostLifecycle.observe()
    try SharingTestSeams.shared.releaseOnBackground()
  }

  func simulateBackground() throws -> Promise<Void> {
    let promise = Promise<Void>()
    DispatchQueue.main.async {
      SharingHostLifecycle.simulateBackground()
      promise.resolve(withResult: ())
    }
    return promise
  }

  func simulateForeground() throws -> Promise<Void> {
    let promise = Promise<Void>()
    DispatchQueue.main.async {
      SharingHostLifecycle.simulateForeground()
      promise.resolve(withResult: ())
    }
    return promise
  }

  func listBatches() throws -> Promise<[ShareBatchRecord]> {
    Promise.parallel(Self.queue) { try Self.converting { try SharingStoreInspector.list() } }
  }

  func seedBatch(state: ShareBatchState, expiresAt: Double?) throws -> Promise<String> {
    Promise.parallel(Self.queue) { try Self.converting { try SharingStoreInspector.seed(state, expiresAt: expiresAt) } }
  }

  func sweep(now: Double) throws -> Promise<Void> {
    Promise.parallel(Self.queue) { try Self.converting { try SharingStoreInspector.sweep(now: now) } }
  }

  func reset() throws { Self.resetSeams() }

  func openInCallbacks() throws -> [OpenInCallback] { OpenInCallbackLog.shared.all }

  func clearOpenInCallbacks() throws { OpenInCallbackLog.shared.clear() }

  func failNextShareCopy(attachmentIndex: Double) throws {
    guard attachmentIndex.isFinite, attachmentIndex >= 0, attachmentIndex.rounded() == attachmentIndex,
      attachmentIndex <= Double(Int32.max) else {
      throw FileSystemError(.invalidArgument, "attachmentIndex must be a non-negative integer")
    }
    SharingFaultSeams.shared.armCopyFailure(attachment: Int(attachmentIndex))
  }

  func overstateNextShareEstimate(extraBytes: Double) throws {
    guard extraBytes.isFinite, extraBytes >= 0, extraBytes.rounded() == extraBytes else {
      throw FileSystemError(.invalidArgument, "extraBytes must be a non-negative integer")
    }
    SharingFaultSeams.shared.armEstimateExcess(bytes: extraBytes)
  }

  func declineNextSharePresentation() throws { SharingFaultSeams.shared.armPresentationDecline() }

  func failNextOpenInPresentation() throws { SharingFaultSeams.shared.armOpenInPresentationFailure() }

  func failNextActivityCompletion() throws { SharingFaultSeams.shared.armActivityCompletionFailure() }

  func scriptNextShareTarget(component: String) throws {
    throw FileSystemError(.unsupportedScheme, "iOS has no component targeting; the share sheet cannot be scripted to a recipient")
  }

  func failNextShareCleanup() throws { SharingFaultSeams.shared.armCleanupFailure() }

  func failNextSweep() throws { SharingFaultSeams.shared.armSweepFailure() }

  private static func resetSeams() {
    SharingTestSeams.shared.reset()
    SharingFaultSeams.shared.reset()
  }

  private static func setRecording(_ isRecording: Bool) {
    SharingFaultSeams.shared.recordsPresentations = isRecording
    OpenInCallbackLog.shared.isRecording = isRecording
  }

  private static func seconds(_ milliseconds: Double) throws -> TimeInterval {
    guard milliseconds.isFinite, milliseconds > 0 else {
      throw FileSystemError(.invalidArgument, "timeoutMs must be a positive number")
    }
    return milliseconds / 1000
  }

  private static func converting<T>(_ work: () throws -> T) throws -> T {
    do { return try work() } catch { throw FileSystemError.convert(error) }
  }
}
