import Foundation
import NitroModules

/// Test-only root for picker seams, counters and controlled shared-gate reservations.
final class HybridPickerTestHooks: HybridPickerTestHooksSpec {
  private let presentationToken = UUID()
  private static let holdQueue = DispatchQueue(label: "nitro.picker.test-hooks", qos: .userInitiated, attributes: .concurrent)
  /// Chosen once per native process: a React reload keeps it, a relaunched process gets a new one.
  private static let processId = UUID().uuidString.lowercased()

  func reservePresentation() throws -> Promise<Void> {
    let promise = Promise<Void>()
    let token = presentationToken
    DispatchQueue.main.async {
      do {
        try FileSystemPresentationGate.acquire(token)
        promise.resolve(withResult: ())
      } catch { promise.reject(withError: error) }
    }
    return promise
  }

  func releasePresentation() throws -> Promise<Void> {
    let promise = Promise<Void>()
    let token = presentationToken
    DispatchQueue.main.async {
      FileSystemPresentationGate.release(token)
      promise.resolve(withResult: ())
    }
    return promise
  }

  func hasPresentation() throws -> Promise<Bool> {
    let promise = Promise<Bool>()
    DispatchQueue.main.async { promise.resolve(withResult: FileSystemPresentationGate.hasPresentation) }
    return promise
  }

  var grantsAcquired: Double { Double(PickerTestSeams.shared.grantsAcquired) }
  var grantsReleased: Double { Double(PickerTestSeams.shared.grantsReleased) }
  var importSinksOpened: Double { Double(PickerTestSeams.shared.sinksOpened) }
  var nativeRequestsStarted: Double { Double(PickerTestSeams.shared.requestsStarted) }
  var presentationsStarted: Double { Double(PickerTestSeams.shared.presentationsStarted) }
  var latePickerCallbacks: Double { Double(PickerTestSeams.shared.latePickerCallbackCount) }
  /// Android chooser intent hints have no equivalent on iOS.
  var lastInitialDirectoryUri: String? { nil }
  var importStagingDirectory: String { PickerImportStore.shared.staging.absoluteString }
  var importPublishedDirectory: String { PickerImportStore.shared.published.absoluteString }

  func scriptNextSelection(uris: [String], persistable: Bool) throws {
    // Sandbox URLs carry no security scope, so `persistable` has nothing to grant on iOS.
    PickerTestSeams.shared.scriptSelection(try PickerScriptedSelection.makeImmediate(uris: uris))
  }

  func scriptNextMediaSelection(uris: [String]) throws {
    let urls = try uris.map { uri -> URL in
      guard let url = URL(string: uri), url.isFileURL else {
        throw FileSystemError(.invalidArgument, "Scripted media selections must be file:// URLs")
      }
      return url
    }
    PickerTestSeams.shared.scriptMediaSelection(urls)
  }

  func scriptNextPickerDisappearance(uris: [String], callbackDelayMs: Double) throws {
    PickerTestSeams.shared.scriptSelection(
      try PickerScriptedSelection.makeAfterDisappearance(uris: uris, callbackDelayMs: callbackDelayMs))
  }

  func declineNextPickerPresentation() throws {
    PickerTestSeams.shared.armPresentationDecline()
  }

  var pickerPresentationDeclineArmed: Bool { PickerTestSeams.shared.presentationDeclineArmed }

  func failImportWrite(sinkOrdinal: Double) throws {
    guard sinkOrdinal >= 1, sinkOrdinal == sinkOrdinal.rounded(.down) else {
      throw FileSystemError(.invalidArgument, "sinkOrdinal must be a positive integer")
    }
    PickerTestSeams.shared.failWrite(sinkOrdinal: Int(sinkOrdinal))
  }

  func revokeGrant(uri: String) throws {
    throw FileSystemError(.unsupportedScheme, "iOS has no revocable URI grants; revoke access from the provider")
  }

  func failGalleryReveal() throws {
    throw FileSystemError(.unsupportedScheme, "iOS Gallery.save has no MediaStore reveal step to fail")
  }

  /// Nothing can be armed on iOS, so there is never a pending arm.
  var galleryRevealFailureArmed: Bool { false }

  func listRegistrations() throws -> Promise<[String]> { PickerAccessRegistry.shared.tokens() }

  var pickHoldStatus: PickHoldStatus { PickerHoldSeams.shared.current }
  var importCleanupFailureArmed: Bool { PickerTestSeams.shared.importCleanupFailureArmed }
  var importCleanupAttempts: Double { Double(PickerTestSeams.shared.importCleanupAttemptCount) }
  var importCleanupFailures: Double { Double(PickerTestSeams.shared.importCleanupFailureCount) }
  var registryCommitFailureArmed: Bool { PickerTestSeams.shared.registryCommitFailureArmed }
  var registryWriteInterruptionArmed: Bool { PickerTestSeams.shared.registryWriteInterruptionArmed }

  func holdNextPick(stage: PickHoldStage, timeoutMs: Double) throws {
    guard timeoutMs.isFinite, timeoutMs > 0 else {
      throw FileSystemError(.invalidArgument, "timeoutMs must be a positive number")
    }
    try PickerHoldSeams.shared.arm(stage, timeout: timeoutMs / 1000)
  }

  func awaitPickHold(timeoutMs: Double) throws -> Promise<PickHoldStatus> {
    guard timeoutMs.isFinite, timeoutMs > 0 else {
      throw FileSystemError(.invalidArgument, "timeoutMs must be a positive number")
    }
    let timeout = timeoutMs / 1000
    return Promise.parallel(Self.holdQueue) { try PickerHoldSeams.shared.awaitHeld(timeout: timeout) }
  }

  func releasePickHold() throws { PickerHoldSeams.shared.release() }

  var snapshotReadHoldState: PickHoldState { SnapshotReadHoldSeams.shared.current }

  func holdNextSnapshotRead(uri: String, timeoutMs: Double) throws {
    guard timeoutMs.isFinite, timeoutMs > 0 else {
      throw FileSystemError(.invalidArgument, "timeoutMs must be a positive number")
    }
    try SnapshotReadHoldSeams.shared.arm(URL.makeFileSystemURL(uri), timeout: timeoutMs / 1000)
  }

  func awaitSnapshotReadHold(timeoutMs: Double) throws -> Promise<Bool> {
    guard timeoutMs.isFinite, timeoutMs > 0 else {
      throw FileSystemError(.invalidArgument, "timeoutMs must be a positive number")
    }
    let timeout = timeoutMs / 1000
    return Promise.parallel(Self.holdQueue) { try SnapshotReadHoldSeams.shared.awaitHeld(timeout: timeout) }
  }

  func releaseSnapshotReadHold() throws { SnapshotReadHoldSeams.shared.release() }

  var directoryListHoldState: PickHoldState { ScopedHoldSeams.directoryList.current }

  func holdNextDirectoryList(uri: String, timeoutMs: Double) throws {
    let timeout = try Self.seconds(timeoutMs)
    try ScopedHoldSeams.directoryList.arm(URL.makeFileSystemURL(uri, isDirectory: true), timeout: timeout)
  }

  func awaitDirectoryListHold(timeoutMs: Double) throws -> Promise<Bool> {
    let timeout = try Self.seconds(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try ScopedHoldSeams.directoryList.awaitHeld(timeout: timeout) }
  }

  func releaseDirectoryListHold() throws { ScopedHoldSeams.directoryList.release() }

  var relocationHoldState: PickHoldState { ScopedHoldSeams.relocation.current }

  func holdNextRelocation(sourceUri: String, timeoutMs: Double) throws {
    let timeout = try Self.seconds(timeoutMs)
    try ScopedHoldSeams.relocation.arm(URL.makeFileSystemURL(sourceUri), timeout: timeout)
  }

  func awaitRelocationHold(timeoutMs: Double) throws -> Promise<RelocationHoldAccess> {
    let timeout = try Self.seconds(timeoutMs)
    return Promise.parallel(Self.holdQueue) { try ScopedHoldSeams.relocation.awaitHeld(timeout: timeout) }
  }

  func releaseRelocationHold() throws { ScopedHoldSeams.relocation.release() }

  func failNextImportCleanup() throws { PickerTestSeams.shared.armImportCleanupFailure() }

  func failNextRegistryCommit() throws { PickerTestSeams.shared.armRegistryCommitFailure() }

  func interruptNextRegistryWrite() throws { PickerTestSeams.shared.armRegistryWriteInterruption() }

  func hasPersistedGrant(uri: String) throws -> Bool {
    throw FileSystemError(.unsupportedScheme, "iOS has no persisted URI grants to inspect")
  }

  func takeHostGrant(uri: String) throws {
    throw FileSystemError(.unsupportedScheme, "iOS has no host-takeable persistable URI grants")
  }

  var nativeProcess: NativeProcessIdentity {
    NativeProcessIdentity(id: Self.processId, pid: Double(ProcessInfo.processInfo.processIdentifier))
  }

  /// The durable kill-window records and the grant-release hold are Android only.
  /// iOS C6 recovery is proven without them, and iOS registrations hold no persisted URI grants.
  func readPickHoldRecord() throws -> Promise<PickHoldRecord?> {
    Promise.rejected(withError: FileSystemError(.unsupportedScheme, "iOS keeps no durable pick-hold record"))
  }

  /// Nothing can be armed on iOS, so the hold is always idle.
  var grantReleaseHoldState: PickHoldState { .idle }

  func holdNextGrantRelease(uri: String, timeoutMs: Double) throws {
    throw FileSystemError(.unsupportedScheme, "iOS has no persisted URI grant release to hold")
  }

  func awaitGrantReleaseHold(timeoutMs: Double) throws -> Promise<String> {
    Promise.rejected(withError: FileSystemError(.unsupportedScheme, "iOS has no persisted URI grant release to hold"))
  }

  /// Nothing can be armed on iOS, so there is nothing to release.
  func releaseGrantReleaseHold() throws {}

  func readGrantReleaseHoldRecord() throws -> Promise<GrantReleaseHoldRecord?> {
    Promise.rejected(withError: FileSystemError(.unsupportedScheme, "iOS has no persisted URI grant release to record"))
  }

  func readCommittedRegistrations() throws -> Promise<[String]> {
    Promise.rejected(withError: FileSystemError(.unsupportedScheme, "iOS registrations hold no persisted URI grants to inspect"))
  }

  func readPendingGrantReleases() throws -> Promise<[String]> {
    Promise.rejected(withError: FileSystemError(.unsupportedScheme, "iOS has no persisted URI grants to release"))
  }

  func reset() throws {
    SnapshotReadHoldSeams.shared.reset()
    ScopedHoldSeams.directoryList.reset()
    ScopedHoldSeams.relocation.reset()
    PickerHoldSeams.shared.reset()
    PickerTestSeams.shared.reset()
  }

  private static func seconds(_ timeoutMs: Double) throws -> TimeInterval {
    guard timeoutMs.isFinite, timeoutMs > 0 else {
      throw FileSystemError(.invalidArgument, "timeoutMs must be a positive number")
    }
    return timeoutMs / 1000
  }
}
