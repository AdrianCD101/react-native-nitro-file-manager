import type { HybridObject } from "react-native-nitro-modules";

import type { GrantReleaseHoldRecord } from "../types/GrantReleaseHoldRecord";
import type { NativeProcessIdentity } from "../types/NativeProcessIdentity";
import type { PickHoldRecord } from "../types/PickHoldRecord";
import type { PickHoldStage } from "../types/PickHoldStage";
import type { PickHoldState } from "../types/PickHoldState";
import type { PickHoldStatus } from "../types/PickHoldStatus";
import type { RelocationHoldAccess } from "../types/RelocationHoldAccess";

/**
 * Test-only seams into the picker. Not part of the public API: it exists so the
 * on-device harness can reach paths that otherwise need a human at the system
 * chooser or a fault the app cannot provoke. Import it from
 * `react-native-nitro-file-manager/src/testing`.
 *
 * Selection and fault seams are one-shot arms cleared by `reset()`. Presentation
 * reservations must be released explicitly in a `finally` block.
 */
export interface PickerTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Observe the shared picker/sharing reservation on its UI owner thread. No UI interaction. */
  hasPresentation(): Promise<boolean>;
  /** Reserve the real presentation gate without OS UI. Pair with releasePresentation in finally. */
  reservePresentation(): Promise<void>;
  /** Release only this test root's reservation; cannot release a real picker/share. */
  releasePresentation(): Promise<void>;
  /**
   * The next pick resolves with these entry URIs as if the user had chosen them,
   * without presenting the chooser. iOS takes `file://` URLs; Android takes
   * `content://` documents of a provider this app owns. With `persistable` the
   * app grants itself a persistable read/write URI permission first (Android
   * only; iOS sandbox URLs need no scope).
   */
  scriptNextSelection(uris: Array<string>, persistable: boolean): void;

  /**
   * The next media pick resolves as if the user had chosen these items in the photo picker,
   * without presenting it. iOS takes `file://` URLs and loads each through an item provider,
   * as the photo picker's results are loaded; Android takes `content://` URIs of a provider
   * this app owns. An empty array is a dismissal. One-shot and cleared by `reset()`.
   * @throws `invalidArgument` on iOS for a URI that is not `file://`.
   */
  scriptNextMediaSelection(uris: Array<string>): void;

  /**
   * iOS only: the next picker acquires then releases its real UI reservation as if its
   * view disappeared, without presenting OS UI. After callbackDelayMs it sends these
   * file:// URLs through that session's selection delegate. Empty URIs send no delegate
   * callback, exercising the bounded dismissal fallback. Export selections use the same
   * scripted copy as scriptNextSelection. One-shot and cleared by reset.
   * @throws `invalidArgument` for a non-positive/non-finite delay or non-file URL;
   * Android throws `unsupportedScheme`.
   */
  scriptNextPickerDisappearance(uris: Array<string>, callbackDelayMs: number): void;

  /**
   * The next unscripted pick or export that reaches the chooser counts its presentation as
   * usual, then behaves as if the system declined to present it: no chooser is shown, the
   * presentation gate is released, and the request rejects `ioError`. A Harness case can so
   * reach the chooser's presentation without OS UI, which matters on Android, where an abort
   * cannot close a chooser once started. Consumed exactly once; cleared by `reset()`.
   */
  declineNextPickerPresentation(): void;

  /** Whether a `declineNextPickerPresentation` arm is still pending. */
  readonly pickerPresentationDeclineArmed: boolean;

  /**
   * iOS selection delegate callbacks received after their picker released the UI slot,
   * including callbacks discarded after cancellation or prior delivery. Zero after reset
   * and always zero on Android. The counter proves arrival, not successful JS settlement.
   */
  readonly latePickerCallbacks: number;

  /**
   * The import copy fails writing its Nth destination file (1-based, counted per
   * process since the last `reset()`) with a disk-full error (`ENOSPC`).
   */
  failImportWrite(sinkOrdinal: number): void;

  /** Android only: revoke every URI permission this app holds on `uri`. */
  revokeGrant(uri: string): void;

  /**
   * Android only: the next `Gallery.save` MediaStore reveal (the `IS_PENDING`
   * clearing update, after the copy has already streamed) fails with `ioError`,
   * as if the platform rejected the reveal. Consumed exactly once; the pending
   * row is still deleted by the library's normal cleanup, leaving no revealed
   * or pending row. iOS has no MediaStore reveal step and throws
   * `unsupportedScheme`.
   */
  failGalleryReveal(): void;

  /**
   * Token ids of the registrations the registry currently holds, read from the
   * committed state (`Picker.persist` returns a token only after its commit).
   * Compare counts before and after a rejected `persist` to prove nothing was committed.
   * It is also the release-ordering barrier: `grantsAcquired` and `grantsReleased` read after
   * it resolves include every acquisition and release triggered before the call.
   */
  listRegistrations(): Promise<Array<string>>;

  /**
   * The next pick to reach `stage` parks there until `releasePickHold()` or `reset()`.
   * There is one hold at a time. Abort does not release it: the request rejects
   * `cancelled` promptly while its worker stays parked, and cleanup follows the release.
   * After `timeoutMs` the parked pick fails with `ioError`; a timeout is a failure, never
   * evidence. Always pair with `releasePickHold()` or `reset()` in a `finally` block.
   * @throws `invalidArgument` while another hold is armed or held, or for a non-positive timeout.
   */
  holdNextPick(stage: PickHoldStage, timeoutMs: number): void;

  /**
   * Resolves once a pick is parked at the armed hold. Rejects `invalidArgument` when
   * nothing is armed or the hold ended without being reached, and `ioError` when no pick
   * reaches it within `timeoutMs`.
   */
  awaitPickHold(timeoutMs: number): Promise<PickHoldStatus>;

  /** Continue the parked pick, or disarm an unreached hold. A no-op when idle. */
  releasePickHold(): void;

  /** The current pick hold. */
  readonly pickHoldStatus: PickHoldStatus;

  /**
   * Park the next async File text/bytes/base64/hash read of this exact entry URI after
   * its native access snapshot is retained, before reading bytes. On iOS, a scripted
   * picker source open of this URI is also parked at its real NSFileCoordinator claim,
   * which lets cancellation tests control provider-style coordination without iCloud.
   * Other URIs and synchronous metadata are unaffected. One-shot; always release in finally.
   * A held read that exceeds timeoutMs rejects ioError, never succeeds on timeout.
   */
  holdNextSnapshotRead(uri: string, timeoutMs: number): void;

  /**
   * Wait for the armed read to park. Resolves with whether the captured snapshot holds
   * effective scoped/provider access (false for a sandbox control). Rejects when no
   * hold is armed, or when it is not reached before timeoutMs.
   */
  awaitSnapshotReadHold(timeoutMs: number): Promise<boolean>;

  /** Release the held read or disarm an unreached read hold. */
  releaseSnapshotReadHold(): void;

  /** Current lifecycle of the independent snapshot-read hold. */
  readonly snapshotReadHoldState: PickHoldState;

  /**
   * Park the next `Directory.list()` of this exact directory URI after its native access
   * snapshot is retained, before it enumerates. The returned entries are built after the
   * release. Other directories, `listInfo()` and `getSize()` are unaffected. One-shot and
   * independent of the other holds; always release in finally. A held list that exceeds
   * timeoutMs rejects ioError, never succeeds on timeout. A held list occupies one of the
   * four filesystem I/O slots on both platforms until it is released.
   * @throws `invalidArgument` while this hold is armed or held, or for a non-positive timeout.
   */
  holdNextDirectoryList(uri: string, timeoutMs: number): void;

  /**
   * Wait for the armed list to park. Resolves with whether the captured snapshot holds
   * effective scoped/provider access (false for a sandbox control). Rejects
   * `invalidArgument` when no list hold is armed or held, and `ioError` when it is not
   * reached before timeoutMs.
   */
  awaitDirectoryListHold(timeoutMs: number): Promise<boolean>;

  /** Release the held list or disarm an unreached list hold. A no-op when idle. */
  releaseDirectoryListHold(): void;

  /** Current lifecycle of the independent directory-list hold. */
  readonly directoryListHoldState: PickHoldState;

  /**
   * Park the next `copy`, `move` or `rename` (of a File or a Directory) whose source is this
   * exact entry URI, inside both the source's and the resolved destination's retained access,
   * before any relocation I/O. A relocation that only targets this URI as its destination is
   * not parked. One-shot and independent of the other holds; always release in finally. A
   * held relocation that exceeds timeoutMs rejects ioError before touching either side. It
   * occupies one of the four filesystem I/O slots on both platforms until it is released.
   * @throws `invalidArgument` while this hold is armed or held, or for a non-positive timeout.
   */
  holdNextRelocation(sourceUri: string, timeoutMs: number): void;

  /**
   * Wait for the armed relocation to park. Resolves with whether its source and destination
   * snapshots hold effective scoped/provider access. Rejects `invalidArgument` when no
   * relocation hold is armed or held, and `ioError` when it is not reached before timeoutMs.
   */
  awaitRelocationHold(timeoutMs: number): Promise<RelocationHoldAccess>;

  /** Release the held relocation or disarm an unreached relocation hold. A no-op when idle. */
  releaseRelocationHold(): void;

  /** Current lifecycle of the independent relocation hold. */
  readonly relocationHoldState: PickHoldState;

  /**
   * The next removal of a copy-mode import's request-owned staging (after a failure or a
   * cancellation) fails with `ioError` and leaves the staging on disk, as an abandoned
   * staging area a later import sweeps. The import error stays the caller's error.
   * Consumed exactly once.
   */
  failNextImportCleanup(): void;

  /** Whether a `failNextImportCleanup` arm is still pending. */
  readonly importCleanupFailureArmed: boolean;

  /** Import staging removals attempted since the last `reset()`, whether they failed or not. */
  readonly importCleanupAttempts: number;

  /** Import staging removals that failed since the last `reset()`, injected or real. */
  readonly importCleanupFailures: number;

  /**
   * The next registry commit (`persist`, `forget`) fails with `ioError` before anything is
   * written, so the previous generation stays authoritative. Consumed exactly once.
   */
  failNextRegistryCommit(): void;

  /** Whether a `failNextRegistryCommit` arm is still pending. */
  readonly registryCommitFailureArmed: boolean;

  /**
   * The next registry commit writes its new generation to the temporary file and is then
   * interrupted with `ioError` before the atomic rename, leaving the temporary file behind
   * as a crash would. The previous generation stays authoritative and the leftover is
   * never read as a registration. Consumed exactly once.
   */
  interruptNextRegistryWrite(): void;

  /** Whether an `interruptNextRegistryWrite` arm is still pending. */
  readonly registryWriteInterruptionArmed: boolean;

  /**
   * Android only: whether the system holds a persisted URI permission with read access on
   * the tree or document root of `uri` (read from `ContentResolver.persistedUriPermissions`).
   * iOS has no persisted URI grants and throws `unsupportedScheme`.
   */
  hasPersistedGrant(uri: string): boolean;

  /**
   * Android only: this app, as the host, takes its own persistable read/write grant on the
   * root of `uri`, as an app would before the library sees the same tree. The library must
   * never release or revoke a grant it did not take. iOS throws `unsupportedScheme`.
   */
  takeHostGrant(uri: string): void;

  /**
   * The running native process. Its `id` is chosen once per process: a React runtime reload
   * keeps it and a process restart replaces it, so a driver that saved it before a kill can
   * prove after relaunch that the native process was really replaced. Cheap and in memory.
   */
  readonly nativeProcess: NativeProcessIdentity;

  /**
   * Android only: the durable record of the last pick that parked at the pick hold, or
   * `undefined` when none has since the last `reset()`. It is written to app-private storage
   * before the hold reads `held`, so it survives the process being killed while the pick is
   * parked; at `beforeCommit` it names the request whose complete, unpublished staging a later
   * import must sweep (C6). Released and timed-out holds keep it, and the next parked pick
   * replaces it. If it cannot be written, the hold ends unreached and the pick fails with
   * `ioError`. iOS rejects `unsupportedScheme`.
   */
  readPickHoldRecord(): Promise<PickHoldRecord | undefined>;

  /**
   * Android only (S8): park the next grant-release pass of the persisted grant that covers
   * `uri` (its tree or document root, as `readPendingGrantReleases` spells it). A pass reaches the
   * hold once no registration references that grant record, so after `forget` has committed the
   * invalidation, and before it checks for live holders or releases anything. Any recovery pass
   * can reach it: inside `forget`, `persist` or `restore`, one scheduled after the last holder is
   * dropped, or the one at startup. While it is parked the registry's serial owner waits, so
   * `persist`, `restore`, `forget` and `listRegistrations` queue behind it; inspect with
   * `readCommittedRegistrations`, `readPendingGrantReleases` and `hasPersistedGrant`. The pass
   * writes a durable record (`readGrantReleaseHoldRecord`) before the hold reads `held`. After the
   * release it continues,
   * and a live holder still defers the release. A pass parked past `timeoutMs` releases nothing,
   * leaves the record pending for a later pass and reads `timed-out`; `forget` still resolves,
   * because release after its commit is best effort. One-shot; always release in finally.
   * @throws `invalidArgument` for a URI that is not `content://`, a non-positive timeout, or
   * while this hold is armed or held. iOS throws `unsupportedScheme`.
   */
  holdNextGrantRelease(uri: string, timeoutMs: number): void;

  /**
   * Wait for the armed grant release to park. Resolves with the parked grant record's root URI.
   * Rejects `invalidArgument` when nothing is armed or held, and `ioError` when it is not reached
   * before `timeoutMs`. iOS rejects `unsupportedScheme`.
   */
  awaitGrantReleaseHold(timeoutMs: number): Promise<string>;

  /** Continue the parked grant release, or disarm an unreached one. A no-op when idle and on iOS. */
  releaseGrantReleaseHold(): void;

  /** Current lifecycle of the grant-release hold. Always `idle` on iOS. */
  readonly grantReleaseHoldState: PickHoldState;

  /**
   * Android only: the durable record of the last grant release that parked at the
   * grant-release hold, or `undefined` when none has since the last `reset()`. Like
   * `readPickHoldRecord`, it survives the process being killed while parked.
   * iOS rejects `unsupportedScheme`.
   */
  readGrantReleaseHoldRecord(): Promise<GrantReleaseHoldRecord | undefined>;

  /**
   * Android only: tokens of the committed registrations, sorted, spelled as `Picker.persist`
   * returns them. Read from app-private storage without waiting for the registry's serial owner,
   * so it answers while a grant release is parked. Unlike `listRegistrations`, it does not wait
   * for a scheduled recovery pass. Each call reads one whole committed generation, but this and
   * `readPendingGrantReleases` read separately, so a commit between the calls shows in only one.
   * They are two methods, not one struct, so the generated Swift compiles on Xcode 26 (ADR-0028).
   * iOS rejects `unsupportedScheme`.
   */
  readCommittedRegistrations(): Promise<Array<string>>;

  /**
   * Android only: grant records that no committed registration references, sorted by their root
   * URI: release obligations a recovery pass still owes. A record stays here while a live holder
   * defers its release, and after a process dies before the release. Read from disk like
   * `readCommittedRegistrations`, without waiting for the registry's serial owner.
   * iOS rejects `unsupportedScheme`.
   */
  readPendingGrantReleases(): Promise<Array<string>>;

  /**
   * Clear armed selections and faults, release the pick, snapshot-read, directory-list,
   * relocation and grant-release holds, clear the durable hold records, and zero the counters.
   */
  reset(): void;

  /**
   * Persistable grants this library has taken since the last `reset()`. Read it after
   * `await listRegistrations()`, the release-ordering barrier.
   */
  readonly grantsAcquired: number;

  /**
   * Persistable grants this library has released since the last `reset()`. A read after
   * `await listRegistrations()` sees every release triggered before that call (a dropped
   * holder, a closed handle, `forget`): on iOS the release runs on the registry's serial
   * queue, and on Android `listRegistrations` joins the pending recovery pass.
   */
  readonly grantsReleased: number;

  /** Destination files the import copy has opened since the last `reset()`. */
  readonly importSinksOpened: number;

  /**
   * Requests that passed input validation and began native work since the last
   * `reset()`, across `pickFile`, `pickFiles`, `pickDirectory` and `exportFile`.
   * A request rejected for a malformed filter, foreign `initialDirectory` or
   * unusable `suggestedName`, or aborted before it started, is not counted.
   */
  readonly nativeRequestsStarted: number;

  /**
   * Chooser presentations attempted since the last `reset()`: counted where the
   * system chooser would be shown, after the presentation gate is acquired, and
   * also where `scriptNextSelection` stands in for it. Requests rejected before
   * that point (validation, pre-abort, "already open") are not counted.
   */
  readonly presentationsStarted: number;

  /**
   * Android `EXTRA_INITIAL_URI` from the most recent attempted chooser presentation,
   * including scripted selections. Undefined after reset, without a hint, and on iOS.
   */
  readonly lastInitialDirectoryUri: string | undefined;

  /** Where in-flight imports are staged, as a directory URI. */
  readonly importStagingDirectory: string;

  /** Where finished imports are published, as a directory URI. */
  readonly importPublishedDirectory: string;

  /**
   * Whether a `failGalleryReveal` arm is still pending (not yet consumed by a
   * reveal). Always `false` on iOS, where nothing can be armed.
   */
  readonly galleryRevealFailureArmed: boolean;
}
