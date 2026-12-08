import type { HybridObject } from "react-native-nitro-modules";

import type { OpenInCallback } from "../types/OpenInCallback";
import type { ShareBatchRecord } from "../types/ShareBatchRecord";
import type { ShareBatchState } from "../types/ShareBatchState";
import type { ShareHoldStage } from "../types/ShareHoldStage";
import type { ShareHoldStatus } from "../types/ShareHoldStatus";
import type { SharePresentation } from "../types/SharePresentation";

/**
 * Test-only seams into sharing preparation and the share cache. Not part of the
 * public API: it exists so the on-device harness and the QA drivers can land an
 * abort or a process kill at a deterministic preparation point, and read or
 * sweep the persisted share cache. Import it from
 * `react-native-nitro-file-manager/src/testing`.
 *
 * There is one hold at a time. Always pair `holdNextShare` with `releaseHold()`
 * or `reset()` in a `finally` block; a held share that is never released fails
 * with `ioError` when its timeout passes. A timeout is a failure, never evidence.
 */
export interface SharingTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * The next share to reach `stage` parks there until `releaseHold()`, `reset()`
   * or its runtime's teardown (on Android, once the replacement runtime has created
   * its `Sharing` or `SharingTestHooks` root). Abort does not release it: the share rejects
   * `cancelled` promptly while its worker stays parked, and cleanup follows the
   * release. After `timeoutMs` the parked share fails with `ioError`.
   * @throws `invalidArgument` while another hold is armed or held, or for a
   * non-positive timeout.
   */
  holdNextShare(stage: ShareHoldStage, timeoutMs: number): void;

  /**
   * Resolves once a share is parked at the armed hold. Rejects `invalidArgument`
   * when nothing is armed or the hold ended without being reached, and `ioError`
   * when no share reaches it within `timeoutMs`.
   */
  awaitHold(timeoutMs: number): Promise<ShareHoldStatus>;

  /** Continue the parked share, or disarm an unreached hold. A no-op when idle. */
  releaseHold(): void;

  /**
   * Release the parked share from the presentation of the next share: once another
   * batch's sheet is accepted (iOS) or its chooser is started (Android), the held
   * share continues, so it unwinds while that sheet is up. Cleared by `releaseHold()`,
   * `reset()` and by firing.
   * @throws `invalidArgument` unless a share is `held`.
   */
  releaseHoldOnNextPresentation(): void;

  /** Whether `releaseHoldOnNextPresentation()` is waiting for another share's presentation. */
  readonly releaseOnNextPresentationArmed: boolean;

  /**
   * Release the parked share natively when the app next goes to the background, so the
   * release lands while JS may be paused: on iOS at `UIApplication.didEnterBackgroundNotification`,
   * on Android when the app's last started Activity stops other than for a configuration
   * change. `simulateBackground()` fires it through the same native path. Cleared by
   * `releaseHold()`, `reset()` and by firing.
   * @throws `invalidArgument` unless a share is `held`.
   */
  releaseHoldOnBackground(): void;

  /** Whether `releaseHoldOnBackground()` is waiting for the app to go to the background. */
  readonly releaseOnBackgroundArmed: boolean;

  /**
   * Behave as if the app went to the background while its screen stays in front: the native
   * background observers run, which fires a `releaseHoldOnBackground()` arm, and until
   * `simulateForeground()` or `reset()` every presenter check (`share` and `openWith`, at the
   * start and before presenting, and every pick and export before its chooser) fails as it
   * does when the app is not the foreground app, with `notForeground` on both platforms.
   * Resolves once the observers have run on the main thread.
   */
  simulateBackground(): Promise<void>;

  /**
   * End a simulated background, as a return to the app would: sharing treats the host as in
   * front again when it really is. A no-op when no background is simulated. Resolves on the
   * main thread, after anything queued there before the call.
   */
  simulateForeground(): Promise<void>;

  /** Whether a `simulateBackground()` is in effect. `reset()` ends it. */
  readonly backgroundSimulated: boolean;

  /** The current hold. */
  readonly holdStatus: ShareHoldStatus;

  /** Every batch in the share cache, read from its persisted record. */
  listBatches(): Promise<Array<ShareBatchRecord>>;

  /**
   * Write a batch the way preparation does, with one attachment `0/seeded.txt`
   * containing `seeded share batch\n` (19 bytes, `text/plain`), and the given
   * record. `expiresAt` (epoch milliseconds) is required for `presented` and
   * rejected otherwise. Resolves with the batch id.
   */
  seedBatch(state: ShareBatchState, expiresAt?: number): Promise<string>;

  /**
   * Run the production retention sweep now, as a later share would, with `now`
   * (epoch milliseconds) as the clock. Pinned batches are skipped; `preparing`
   * and unrecorded batches are removed; `armed` records get `now` + 24 hours;
   * `presented` batches whose expiry is at or before `now` are removed.
   */
  sweep(now: number): Promise<void>;

  /** The share-cache root, as a `file://` directory URI. */
  readonly stagingDirectory: string;

  /**
   * iOS only: every open-in delegate callback recorded since the last
   * `clearOpenInCallbacks()`, in arrival order, across every `Sharing.openWith` session.
   * Android has no open-in delegate and always returns an empty list.
   */
  openInCallbacks(): Array<OpenInCallback>;

  /** Forget every recorded open-in callback. A no-op on Android. */
  clearOpenInCallbacks(): void;

  /**
   * The next share's copy of attachment `attachmentIndex` (0-based, in request order)
   * fails at its first write with a disk-full error (`ENOSPC`, mapped to `ioError` by the
   * same errno mapping a real write uses; the message starts `Injected share copy failure`
   * and carries the platform's "No space left on device" text), after the destination file
   * was created and every earlier attachment was copied. Consumed exactly once, by the
   * first share that reaches that attachment.
   * @throws `invalidArgument` for a negative or non-integer index.
   */
  failNextShareCopy(attachmentIndex: number): void;

  /** Whether a `failNextShareCopy` arm is still pending. */
  readonly shareCopyFailureArmed: boolean;

  /**
   * The next share's byte estimate is `extraBytes` larger than its sources' sizes, as when a
   * source shrinks after it is measured. A batch with no known total keeps it unknown. Consumed
   * by the next share that makes its estimate; `reset()` clears it.
   * @throws `invalidArgument` for a negative or non-integer count.
   */
  overstateNextShareEstimate(extraBytes: number): void;

  /**
   * The next batch cleanup (`discard` of a failed, cancelled or declined share) fails
   * with `ioError` and leaves the batch on disk for a later sweep. Consumed exactly once.
   */
  failNextShareCleanup(): void;

  /** Whether a `failNextShareCleanup` arm is still pending. */
  readonly shareCleanupFailureArmed: boolean;

  /** Batch cleanups started since the last `reset()`, whether they failed or not. */
  readonly shareCleanupAttempts: number;

  /** Batch cleanups that failed since the last `reset()`, injected or real. */
  readonly shareCleanupFailures: number;

  /**
   * Native share-sheet presentation attempts since the last `reset()`. Incremented
   * immediately before asking the system to present, including attempts it refuses.
   * Counts `Sharing.share` only, never `Sharing.openWith`; dismissal does not clear it.
   * Process-local, shared across hook instances, and not persisted. Hook disposal
   * resets it (including iOS runtime teardown); Android also resets it when a
   * replacement runtime creates its `Sharing` or `SharingTestHooks` root.
   * Read after the request and its cleanup settle; do not reset during observation.
   */
  readonly sharePresentationAttempts: number;

  /**
   * Open-with (`Sharing.openWith`) presentation attempts since the last `reset()`. Incremented
   * immediately before asking the system to present the open-with menu (iOS) or start the
   * viewer chooser (Android), including attempts it refuses. Counts `Sharing.openWith` only,
   * never `Sharing.share`. Same lifetime rules as `sharePresentationAttempts`.
   */
  readonly openInPresentationAttempts: number;

  /**
   * Sharing operations that are bound and not yet terminal (preparing or presented),
   * across every runtime in the process. A gauge of live state, not a count: `reset()`
   * does not zero it, so a leak in one test is visible in the next. Zero when idle.
   */
  readonly liveOperations: number;

  /**
   * Open-with sessions that still own a native controller and gate reservation (iOS:
   * `OpenInSession.sessions`; Android: open sessions in `SharingSession.sessions`). A gauge;
   * `reset()` does not zero it. Zero when idle.
   */
  readonly openInSessionsLive: number;

  /**
   * Access leases held on open-with sources. iOS: one per `OpenInSource` from its capture until
   * the last copy of the source is released, so a lease outlives the JS settlement while
   * native sending continues. Android: the source backend an open session retains until the
   * originating Activity returns, so it moves with `openInSessionsLive`. A gauge;
   * `reset()` does not zero it. Zero when idle.
   */
  readonly openInAccessLeases: number;

  /**
   * The next retention sweep (a share's own or `sweep(now)`) fails with `ioError`
   * before it inspects any batch. Consumed exactly once.
   */
  failNextSweep(): void;

  /** Whether a `failNextSweep` arm is still pending. */
  readonly sweepFailureArmed: boolean;

  /**
   * What the library handed the OS for the last `Sharing.share` or `Sharing.openWith`
   * presentation, or undefined since the last `reset()`. Captured at the point the
   * presentation counters increment (after the `before-presentation` hold, after the
   * commit), so a request that never reaches presentation records nothing. Record only:
   * it says what the library passed, never what the OS did with it. Same lifetime rules
   * as `sharePresentationAttempts`.
   */
  readonly lastSharePresentation: SharePresentation | undefined;

  /**
   * Whether shares and opens keep what `lastSharePresentation` and `openInCallbacks()` read.
   * Creating these hooks turns it on. An app without them never records, so nothing it shares
   * stays in memory. Turning it off drops what is kept; `reset()` leaves it as it is.
   */
  recordsPresentations: boolean;

  /**
   * The next `Sharing.share` records its presentation and increments the counter as usual,
   * then behaves as if the OS declined to present: no sheet or chooser is shown, the batch
   * is discarded and the share rejects `ioError`. Lets a Harness case read
   * `lastSharePresentation` with no system UI. Consumed exactly once.
   */
  declineNextSharePresentation(): void;

  /** Whether a `declineNextSharePresentation` arm is still pending. */
  readonly sharePresentationDeclineArmed: boolean;

  /**
   * iOS only: the next `Sharing.openWith` records its presentation and increments
   * `openInPresentationAttempts` as usual, then behaves as if
   * `UIDocumentInteractionController.presentOpenInMenu` returned `false`: no menu is shown,
   * the session and reservation are released and the open rejects `noHandler`. Consumed
   * exactly once. Android has no open-in menu and throws `unsupportedScheme`.
   */
  failNextOpenInPresentation(): void;

  /** Whether a `failNextOpenInPresentation` arm is still pending. Always false on Android. */
  readonly openInPresentationFailureArmed: boolean;

  /**
   * iOS only: the next `Sharing.share` records its presentation and increments
   * `sharePresentationAttempts` as usual, then, with no sheet shown, takes the accepted
   * presentation path (the batch record becomes `presented` with its 24-hour expiry) and
   * delivers the activity completion handler `completed: false` with a non-nil error for
   * the Print activity, followed by the sheet's disappearance. The share rejects with the
   * mapped error. Consumed exactly once. Android has no activity completion and throws
   * `unsupportedScheme`.
   */
  failNextActivityCompletion(): void;

  /** Whether a `failNextActivityCompletion` arm is still pending. Always false on Android. */
  readonly activityCompletionFailureArmed: boolean;

  /**
   * Android only: the next `Sharing.share` starts `component` (a flattened
   * `ComponentName`, for example `com.pkg/.HarnessShareReceiver`) directly with the share
   * intent and no chooser. The share settles `handedOff` with `activity` set to
   * `component`. Consumed exactly once. iOS has no component targeting and throws
   * `unsupportedScheme`.
   * @throws `invalidArgument` for a string that is not a flattened component name.
   */
  scriptNextShareTarget(component: string): void;

  /** Whether a `scriptNextShareTarget` arm is still pending. Always false on iOS. */
  readonly shareTargetScripted: boolean;

  /**
   * Release any hold and return to `idle`; disarm every fault, end a simulated background and
   * zero the counters.
   */
  reset(): void;
}
