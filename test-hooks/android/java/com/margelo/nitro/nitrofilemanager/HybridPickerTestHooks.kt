package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise

/** Test-only root for picker seams, counters and controlled shared-gate reservations. */
@Keep
@DoNotStrip
class HybridPickerTestHooks : HybridPickerTestHooksSpec() {
  private val presentationToken = Any()
  private val cachedImportStagingDirectoryUri =
    canonicalTestCacheDirectoryUri(PickerCachePaths.STAGING_DIRECTORY)
  private val cachedImportPublishedDirectoryUri =
    canonicalTestCacheDirectoryUri(PickerCachePaths.PUBLISHED_DIRECTORY)

  override fun reservePresentation(): Promise<Unit> =
    Promise.async(SharingDispatcher.main) { FileSystemPresentationGate.acquire(presentationToken) }

  override fun releasePresentation(): Promise<Unit> =
    Promise.async(SharingDispatcher.main) { FileSystemPresentationGate.release(presentationToken) }

  override fun hasPresentation(): Promise<Boolean> =
    Promise.async(SharingDispatcher.main) { FileSystemPresentationGate.hasPresentation }

  override val grantsAcquired: Double get() = PickerTestSeams.grantsAcquired.get().toDouble()
  override val grantsReleased: Double get() = PickerTestSeams.grantsReleased.get().toDouble()
  override val importSinksOpened: Double get() = PickerTestSeams.sinksOpened.get().toDouble()
  override val nativeRequestsStarted: Double get() = PickerTestSeams.requestsStarted.get().toDouble()
  override val presentationsStarted: Double get() = PickerTestSeams.presentationsStarted.get().toDouble()
  override val latePickerCallbacks: Double get() = 0.0
  override val lastInitialDirectoryUri: String? get() = PickerTestSeams.lastInitialDirectoryUri
  override val importStagingDirectory: String get() = cachedImportStagingDirectoryUri
  override val importPublishedDirectory: String get() = cachedImportPublishedDirectoryUri

  override fun scriptNextSelection(uris: Array<String>, persistable: Boolean) {
    val parsed = uris.map(Uri::parse)
    val flags = PickerTestGrantFlags.selection(persistable)
    if (persistable) {
      // A real chooser result carries a grant from the provider's app. This app owns
      // the harness provider, so it can grant itself the same persistable permission.
      PickerTestUriPermissions.grantSelf(parsed, flags)
    }
    PickerTestSeams.scriptResult(parsed, flags)
  }

  override fun scriptNextMediaSelection(uris: Array<String>) = PickerTestSeams.scriptMediaResult(uris.map(Uri::parse))

  override fun scriptNextPickerDisappearance(uris: Array<String>, callbackDelayMs: Double) {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Delayed picker delegates are an iOS test seam")
  }

  override fun declineNextPickerPresentation() = PickerTestSeams.armPresentationDecline()

  override val pickerPresentationDeclineArmed: Boolean get() = PickerTestSeams.presentationDeclineArmed

  override fun failImportWrite(sinkOrdinal: Double) {
    if (sinkOrdinal < 1 || sinkOrdinal != Math.floor(sinkOrdinal)) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "sinkOrdinal must be a positive integer")
    }
    PickerTestSeams.failWrite(sinkOrdinal.toInt())
  }

  override fun revokeGrant(uri: String) {
    PickerTestUriPermissions.revoke(Uri.parse(uri))
  }

  override fun failGalleryReveal() = PickerTestSeams.failNextGalleryReveal()

  override val galleryRevealFailureArmed: Boolean get() = PickerTestSeams.galleryRevealFailureArmed()

  override fun listRegistrations(): Promise<Array<String>> = Promise.async(PickerDispatcher.io) { PickerAccessRegistry.tokens() }

  override val pickHoldStatus: PickHoldStatus get() = PickerHoldSeams.current
  override val importCleanupFailureArmed: Boolean get() = PickerTestSeams.importCleanupFailureArmed
  override val importCleanupAttempts: Double get() = PickerTestSeams.importCleanupAttemptCount.toDouble()
  override val importCleanupFailures: Double get() = PickerTestSeams.importCleanupFailureCount.toDouble()
  override val registryCommitFailureArmed: Boolean get() = PickerTestSeams.registryCommitFailureArmed
  override val registryWriteInterruptionArmed: Boolean get() = PickerTestSeams.registryWriteInterruptionArmed

  override fun holdNextPick(stage: PickHoldStage, timeoutMs: Double) = PickerHoldSeams.arm(stage, timeoutMilliseconds(timeoutMs))

  override fun awaitPickHold(timeoutMs: Double): Promise<PickHoldStatus> {
    val timeout = timeoutMilliseconds(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { PickerHoldSeams.awaitHeld(timeout) }
  }

  override fun releasePickHold() = PickerHoldSeams.release()

  override val snapshotReadHoldState: PickHoldState get() = SnapshotReadHoldSeams.current

  override fun holdNextSnapshotRead(uri: String, timeoutMs: Double) {
    val timeout = timeoutMilliseconds(timeoutMs)
    if (Uri.parse(uri).scheme !in setOf("file", "content", "asset")) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a file, content or asset entry URI")
    }
    SnapshotReadHoldSeams.arm(uri, timeout)
  }

  override fun awaitSnapshotReadHold(timeoutMs: Double): Promise<Boolean> {
    val timeout = timeoutMilliseconds(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { SnapshotReadHoldSeams.awaitHeld(timeout) }
  }

  override fun releaseSnapshotReadHold() = SnapshotReadHoldSeams.release()

  override val directoryListHoldState: PickHoldState get() = ScopedHoldSeams.directoryList.current

  override fun holdNextDirectoryList(uri: String, timeoutMs: Double) =
    ScopedHoldSeams.directoryList.arm(entryUri(uri), timeoutMilliseconds(timeoutMs))

  override fun awaitDirectoryListHold(timeoutMs: Double): Promise<Boolean> {
    val timeout = timeoutMilliseconds(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { ScopedHoldSeams.directoryList.awaitHeld(timeout) }
  }

  override fun releaseDirectoryListHold() = ScopedHoldSeams.directoryList.release()

  override val relocationHoldState: PickHoldState get() = ScopedHoldSeams.relocation.current

  override fun holdNextRelocation(sourceUri: String, timeoutMs: Double) =
    ScopedHoldSeams.relocation.arm(entryUri(sourceUri), timeoutMilliseconds(timeoutMs))

  override fun awaitRelocationHold(timeoutMs: Double): Promise<RelocationHoldAccess> {
    val timeout = timeoutMilliseconds(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { ScopedHoldSeams.relocation.awaitHeld(timeout) }
  }

  override fun releaseRelocationHold() = ScopedHoldSeams.relocation.release()

  override fun failNextImportCleanup() = PickerTestSeams.armImportCleanupFailure()

  override fun failNextRegistryCommit() = PickerTestSeams.armRegistryCommitFailure()

  override fun interruptNextRegistryWrite() = PickerTestSeams.armRegistryWriteInterruption()

  override fun hasPersistedGrant(uri: String): Boolean {
    return PickerTestUriPermissions.hasPersistedReadPermission(Uri.parse(uri))
  }

  override fun takeHostGrant(uri: String) = PickerTestUriPermissions.takeHostGrant(Uri.parse(uri))

  override val nativeProcess: NativeProcessIdentity get() = NativeProcessWitness.identity

  override fun readPickHoldRecord(): Promise<PickHoldRecord?> = Promise.async(PickerDispatcher.io) { PickerHoldRecords.readPick() }

  override val grantReleaseHoldState: PickHoldState get() = ScopedHoldSeams.grantRelease.current

  override fun holdNextGrantRelease(uri: String, timeoutMs: Double) =
    ScopedHoldSeams.grantRelease.arm(grantKey(uri), timeoutMilliseconds(timeoutMs))

  override fun awaitGrantReleaseHold(timeoutMs: Double): Promise<String> {
    val timeout = timeoutMilliseconds(timeoutMs)
    return Promise.async(PickerDispatcher.completion) { ScopedHoldSeams.grantRelease.awaitHeld(timeout) }
  }

  override fun releaseGrantReleaseHold() = ScopedHoldSeams.grantRelease.release()

  override fun readGrantReleaseHoldRecord(): Promise<GrantReleaseHoldRecord?> =
    Promise.async(PickerDispatcher.io) { PickerHoldRecords.readGrantRelease() }

  override fun readCommittedRegistrations(): Promise<Array<String>> =
    Promise.async(PickerDispatcher.io) { PickerRegistryInspector.registrations() }

  override fun readPendingGrantReleases(): Promise<Array<String>> =
    Promise.async(PickerDispatcher.io) { PickerRegistryInspector.pendingGrantReleases() }

  override fun reset() {
    SnapshotReadHoldSeams.reset()
    ScopedHoldSeams.directoryList.reset()
    ScopedHoldSeams.relocation.reset()
    ScopedHoldSeams.grantRelease.reset()
    PickerHoldSeams.reset()
    PickerTestSeams.reset()
  }

  /** The grant record a grant-release hold targets: the persisted root covering a `content://` URI. */
  private fun grantKey(uri: String): String {
    val parsed = Uri.parse(uri)
    if (parsed.scheme != "content") {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a content:// URI covered by a persisted grant")
    }
    return PickerGrantIdentity.root(parsed).toString()
  }

  /** The URI a scoped hold targets, compared exactly with the entry's own `uri`. */
  private fun entryUri(uri: String): String {
    if (Uri.parse(uri).scheme !in setOf("file", "content", "asset")) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a file, content or asset entry URI")
    }
    return uri
  }

}
