import type { HybridObject } from "react-native-nitro-modules";

import type { GrantReleaseHoldRecord } from "../types/GrantReleaseHoldRecord";
import type { NativeProcessIdentity } from "../types/NativeProcessIdentity";
import type { PickHoldRecord } from "../types/PickHoldRecord";
import type { PickHoldStage } from "../types/PickHoldStage";
import type { PickHoldState } from "../types/PickHoldState";
import type { PickHoldStatus } from "../types/PickHoldStatus";
import type { RelocationHoldAccess } from "../types/RelocationHoldAccess";

/**
 * Test-only picker seams. Import from `react-native-nitro-file-manager/src/testing`.
 * Selection and fault arms are one-shot and cleared by `reset()`; release presentation
 * reservations in `finally`.
 */
export interface PickerTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Observe the shared picker/sharing reservation on its UI owner thread. No UI interaction. */
  hasPresentation(): Promise<boolean>;
  /** Reserve the real presentation gate without OS UI. Pair with releasePresentation in finally. */
  reservePresentation(): Promise<void>;
  /** Release only this test root's reservation; cannot release a real picker/share. */
  releasePresentation(): Promise<void>;
  /**
   * The next pick resolves with these URIs without presenting the chooser. iOS takes `file://`;
   * Android takes `content://` of a provider this app owns, and with `persistable` grants itself
   * a persistable read/write permission first.
   */
  scriptNextSelection(uris: Array<string>, persistable: boolean): void;

  /**
   * The next media pick resolves with these items without presenting the photo picker. iOS
   * takes `file://` URLs, loaded through item providers; Android takes `content://` of a provider
   * this app owns. Empty is a dismissal. One-shot; cleared by `reset()`.
   * @throws `invalidArgument` on iOS for a URI that is not `file://`.
   */
  scriptNextMediaSelection(uris: Array<string>): void;

  /**
   * iOS only: the next picker takes and releases its UI reservation as if dismissed, without OS
   * UI, then after `callbackDelayMs` sends these `file://` URLs to its delegate; empty sends none,
   * to exercise the dismissal fallback. Exports copy as `scriptNextSelection` does. One-shot;
   * cleared by `reset()`.
   * @throws `invalidArgument` for a non-positive or non-finite delay or a non-file URL;
   * Android throws `unsupportedScheme`.
   */
  scriptNextPickerDisappearance(uris: Array<string>, callbackDelayMs: number): void;

  /**
   * The next unscripted pick or export counts its presentation, then acts as if the system
   * declined it: no chooser, the gate is released, and it rejects `ioError`. Reaches presentation
   * without OS UI, which matters on Android, where an abort cannot close a started chooser.
   * One-shot; cleared by `reset()`.
   */
  declineNextPickerPresentation(): void;

  /** Whether a `declineNextPickerPresentation` arm is still pending. */
  readonly pickerPresentationDeclineArmed: boolean;

  /**
   * iOS selection delegate callbacks that arrived after their picker released the UI slot,
   * discarded ones included; proves arrival, not JS settlement. Zero after `reset()` and on
   * Android.
   */
  readonly latePickerCallbacks: number;

  /**
   * The import copy fails writing its Nth file (1-based, per process since `reset()`) with
   * `ENOSPC`.
   */
  failImportWrite(sinkOrdinal: number): void;

  /** Android only: revoke every URI permission this app holds on `uri`. */
  revokeGrant(uri: string): void;

  /**
   * Android only: the next `Gallery.save` MediaStore reveal (the `IS_PENDING` clear) fails
   * `ioError`; cleanup still deletes the pending row. One-shot. iOS throws `unsupportedScheme`.
   */
  failGalleryReveal(): void;

  /**
   * Token ids of the committed registrations. Also the release-ordering barrier: `grantsAcquired`
   * and `grantsReleased` read after it resolves include everything triggered before the call.
   */
  listRegistrations(): Promise<Array<string>>;

  /**
   * Park the next pick at `stage` until `releasePickHold()` or `reset()`; one hold at a time.
   * Abort rejects `cancelled` at once while the worker stays parked until release. A timed-out
   * pick fails `ioError`. Release in `finally`.
   * @throws `invalidArgument` while another hold is armed or held, or for a non-positive timeout.
   */
  holdNextPick(stage: PickHoldStage, timeoutMs: number): void;

  /**
   * Resolve once a pick parks at the armed hold. Rejects `invalidArgument` when nothing is armed
   * or the hold ended unreached, and `ioError` on timeout.
   */
  awaitPickHold(timeoutMs: number): Promise<PickHoldStatus>;

  /** Continue the parked pick, or disarm an unreached hold. A no-op when idle. */
  releasePickHold(): void;

  /** The current pick hold. */
  readonly pickHoldStatus: PickHoldStatus;

  /**
   * Park the next async File text/bytes/base64/hash read of this exact URI after its access
   * snapshot is retained, before reading. On iOS a scripted picker source open of this URI also
   * parks at its NSFileCoordinator claim. One-shot; release in `finally`. A timed-out read
   * rejects `ioError`.
   */
  holdNextSnapshotRead(uri: string, timeoutMs: number): void;

  /**
   * Resolve once the armed read parks, with whether its snapshot holds scoped/provider access
   * (false for sandbox). Rejects when nothing is armed or on timeout.
   */
  awaitSnapshotReadHold(timeoutMs: number): Promise<boolean>;

  /** Release the held read or disarm an unreached read hold. */
  releaseSnapshotReadHold(): void;

  /** Current lifecycle of the independent snapshot-read hold. */
  readonly snapshotReadHoldState: PickHoldState;

  /**
   * Park the next `Directory.list()` of this exact URI after its access snapshot is retained,
   * before it enumerates; `listInfo()` and `getSize()` are unaffected. One-shot; release in
   * `finally`. A timed-out list rejects `ioError`. Holds one of the four filesystem I/O slots.
   * @throws `invalidArgument` while this hold is armed or held, or for a non-positive timeout.
   */
  holdNextDirectoryList(uri: string, timeoutMs: number): void;

  /**
   * Resolve once the armed list parks, with whether its snapshot holds scoped/provider access.
   * Rejects `invalidArgument` when nothing is armed or held, and `ioError` on timeout.
   */
  awaitDirectoryListHold(timeoutMs: number): Promise<boolean>;

  /** Release the held list or disarm an unreached list hold. A no-op when idle. */
  releaseDirectoryListHold(): void;

  /** Current lifecycle of the independent directory-list hold. */
  readonly directoryListHoldState: PickHoldState;

  /**
   * Park the next `copy`, `move` or `rename` whose source is this exact URI, inside both sides'
   * retained access, before any I/O; a destination match does not park. One-shot; release in
   * `finally`. A timed-out relocation rejects `ioError` before touching either side. Holds one of
   * the four filesystem I/O slots.
   * @throws `invalidArgument` while this hold is armed or held, or for a non-positive timeout.
   */
  holdNextRelocation(sourceUri: string, timeoutMs: number): void;

  /**
   * Resolve once the armed relocation parks, with whether each side holds scoped/provider access.
   * Rejects `invalidArgument` when nothing is armed or held, and `ioError` on timeout.
   */
  awaitRelocationHold(timeoutMs: number): Promise<RelocationHoldAccess>;

  /** Release the held relocation or disarm an unreached relocation hold. A no-op when idle. */
  releaseRelocationHold(): void;

  /** Current lifecycle of the independent relocation hold. */
  readonly relocationHoldState: PickHoldState;

  /**
   * The next removal of a copy-mode import's staging after failure or cancellation fails
   * `ioError` and leaves it for a later sweep; the import keeps its own error. One-shot.
   */
  failNextImportCleanup(): void;

  /** Whether a `failNextImportCleanup` arm is still pending. */
  readonly importCleanupFailureArmed: boolean;

  /** Import staging removals attempted since the last `reset()`, whether they failed or not. */
  readonly importCleanupAttempts: number;

  /** Import staging removals that failed since the last `reset()`, injected or real. */
  readonly importCleanupFailures: number;

  /** The next registry commit (`persist`, `forget`) fails `ioError` before writing. One-shot. */
  failNextRegistryCommit(): void;

  /** Whether a `failNextRegistryCommit` arm is still pending. */
  readonly registryCommitFailureArmed: boolean;

  /**
   * The next registry commit writes its temporary file, then fails `ioError` before the atomic
   * rename, as a crash would; the leftover is never read as a registration. One-shot.
   */
  interruptNextRegistryWrite(): void;

  /** Whether an `interruptNextRegistryWrite` arm is still pending. */
  readonly registryWriteInterruptionArmed: boolean;

  /**
   * Android only: whether a persisted read grant covers the tree or document root of `uri`.
   * iOS throws `unsupportedScheme`.
   */
  hasPersistedGrant(uri: string): boolean;

  /**
   * Android only: the app, as host, takes its own persistable read/write grant on the root of
   * `uri`, which the library must never release. iOS throws `unsupportedScheme`.
   */
  takeHostGrant(uri: string): void;

  /**
   * The running native process. Its `id` survives a JS reload and changes with the process, so
   * a driver can prove a kill really replaced it.
   */
  readonly nativeProcess: NativeProcessIdentity;

  /**
   * Android only: the durable record of the last pick parked at the pick hold, or `undefined`
   * since `reset()`. Written before the hold reads `held`, so it survives a kill; at
   * `beforeCommit` it names the request whose staging a later import must sweep (C6). Released
   * and timed-out holds keep it; the next parked pick replaces it. If it cannot be written, the
   * hold ends unreached and the pick fails `ioError`. iOS rejects `unsupportedScheme`.
   */
  readPickHoldRecord(): Promise<PickHoldRecord | undefined>;

  /**
   * Android only (S8): park the next grant-release pass for the grant covering `uri`, once no
   * registration references it and before it checks holders or releases. Any recovery pass can
   * reach it. While parked, `persist`, `restore`, `forget` and `listRegistrations` queue behind
   * it; inspect with `readCommittedRegistrations`, `readPendingGrantReleases` and
   * `hasPersistedGrant`. A durable record is written before it reads `held`; after release, a
   * live holder still defers the release. A timed-out pass releases nothing, leaves the record
   * pending and reads `timed-out`; `forget` still resolves. One-shot; release in `finally`.
   * @throws `invalidArgument` for a URI that is not `content://`, a non-positive timeout, or
   * while this hold is armed or held. iOS throws `unsupportedScheme`.
   */
  holdNextGrantRelease(uri: string, timeoutMs: number): void;

  /**
   * Resolve once the armed grant release parks, with its grant root URI. Rejects
   * `invalidArgument` when nothing is armed or held, and `ioError` on timeout. iOS rejects
   * `unsupportedScheme`.
   */
  awaitGrantReleaseHold(timeoutMs: number): Promise<string>;

  /** Continue the parked grant release or disarm an unreached one. No-op when idle and on iOS. */
  releaseGrantReleaseHold(): void;

  /** Current lifecycle of the grant-release hold. Always `idle` on iOS. */
  readonly grantReleaseHoldState: PickHoldState;

  /**
   * Android only: the durable record of the last parked grant release, or `undefined` since
   * `reset()`; it survives a kill. iOS rejects `unsupportedScheme`.
   */
  readGrantReleaseHoldRecord(): Promise<GrantReleaseHoldRecord | undefined>;

  /**
   * Android only: sorted tokens of the committed registrations, read from disk without waiting
   * for the registry's owner or a recovery pass, so it answers while a grant release is parked.
   * A commit between this and `readPendingGrantReleases` shows in only one; they are separate so
   * the generated Swift compiles on Xcode 26 (ADR-0028). iOS rejects `unsupportedScheme`.
   */
  readCommittedRegistrations(): Promise<Array<string>>;

  /**
   * Android only: sorted root URIs of grant records no committed registration references, which
   * a recovery pass still owes. Read from disk like `readCommittedRegistrations`.
   * iOS rejects `unsupportedScheme`.
   */
  readPendingGrantReleases(): Promise<Array<string>>;

  /** Clear arms and faults, release every hold, clear the durable hold records, zero counters. */
  reset(): void;

  /** Persistable grants taken since `reset()`. Read after `await listRegistrations()`. */
  readonly grantsAcquired: number;

  /**
   * Persistable grants released since `reset()`. Read after `await listRegistrations()`, which
   * waits for iOS's registry queue and Android's pending recovery pass.
   */
  readonly grantsReleased: number;

  /** Destination files the import copy has opened since the last `reset()`. */
  readonly importSinksOpened: number;

  /**
   * Requests across `pickFile`, `pickFiles`, `pickDirectory` and `exportFile` that passed
   * validation and began native work since `reset()`; pre-aborted ones are not counted.
   */
  readonly nativeRequestsStarted: number;

  /**
   * Chooser presentations since `reset()`, counted after the gate is acquired, scripted
   * selections included. Requests rejected before that point are not counted.
   */
  readonly presentationsStarted: number;

  /**
   * Android `EXTRA_INITIAL_URI` of the last chooser presentation, scripted ones included.
   * Undefined after `reset()`, without a hint, and on iOS.
   */
  readonly lastInitialDirectoryUri: string | undefined;

  /**
   * Android only: whether the last chooser's intent asked the photo picker to keep locations,
   * scripted picks included. `false` after `reset()` and on iOS.
   */
  readonly lastPickRequestedLocation: boolean;

  /** Where in-flight imports are staged, as a directory URI. */
  readonly importStagingDirectory: string;

  /** Where finished imports are published, as a directory URI. */
  readonly importPublishedDirectory: string;

  /** Whether a `failGalleryReveal` arm is still pending. Always `false` on iOS. */
  readonly galleryRevealFailureArmed: boolean;
}
