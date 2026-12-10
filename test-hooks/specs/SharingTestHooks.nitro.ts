import type { HybridObject } from "react-native-nitro-modules";

import type { OpenInCallback } from "../types/OpenInCallback";
import type { ShareBatchRecord } from "../types/ShareBatchRecord";
import type { ShareBatchState } from "../types/ShareBatchState";
import type { ShareHoldStage } from "../types/ShareHoldStage";
import type { ShareHoldStatus } from "../types/ShareHoldStatus";
import type { SharePresentation } from "../types/SharePresentation";

/**
 * Test-only share preparation holds and share-cache seams.
 * Import from `react-native-nitro-file-manager/src/testing`.
 *
 * One hold at a time: pair `holdNextShare` with `releaseHold()` or `reset()` in `finally`. A
 * held share that times out fails `ioError`.
 */
export interface SharingTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * Park the next share at `stage` until `releaseHold()`, `reset()` or its runtime's teardown (on
   * Android, once the replacement runtime creates its `Sharing` or `SharingTestHooks` root).
   * Abort rejects `cancelled` at once while the worker stays parked until release. A timed-out
   * share fails `ioError`.
   * @throws `invalidArgument` while another hold is armed or held, or for a non-positive timeout.
   */
  holdNextShare(stage: ShareHoldStage, timeoutMs: number): void;

  /**
   * Resolve once a share parks at the armed hold. Rejects `invalidArgument` when nothing is
   * armed or the hold ended unreached, and `ioError` on timeout.
   */
  awaitHold(timeoutMs: number): Promise<ShareHoldStatus>;

  /** Continue the parked share, or disarm an unreached hold. A no-op when idle. */
  releaseHold(): void;

  /**
   * Release the parked share once another batch's sheet is accepted (iOS) or its chooser
   * started (Android), so it unwinds while that sheet is up. Cleared by `releaseHold()`, `reset()`
   * and firing.
   * @throws `invalidArgument` unless a share is `held`.
   */
  releaseHoldOnNextPresentation(): void;

  /** Whether `releaseHoldOnNextPresentation()` is waiting for another share's presentation. */
  readonly releaseOnNextPresentationArmed: boolean;

  /**
   * Release the parked share natively when the app next goes to the background, while JS may
   * be paused: iOS at `UIApplication.didEnterBackgroundNotification`, Android when its last
   * started Activity stops other than for a configuration change. `simulateBackground()` fires
   * it too. Cleared by `releaseHold()`, `reset()` and firing.
   * @throws `invalidArgument` unless a share is `held`.
   */
  releaseHoldOnBackground(): void;

  /** Whether `releaseHoldOnBackground()` is waiting for the app to go to the background. */
  readonly releaseOnBackgroundArmed: boolean;

  /**
   * Act as if the app went to the background while its screen stays in front: the native
   * observers run, firing a `releaseHoldOnBackground()` arm, and until `simulateForeground()` or
   * `reset()` every presenter check (`share`, `openWith`, pick, export) fails `notForeground`.
   * Resolves once the observers have run on the main thread.
   */
  simulateBackground(): Promise<void>;

  /**
   * End a simulated background; sharing treats the host as in front again when it really is.
   * A no-op with none simulated. Resolves on the main thread after anything queued before it.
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
   * iOS only: open-in delegate callbacks since `clearOpenInCallbacks()`, in arrival order,
   * across every `Sharing.openWith` session. Android returns an empty list.
   */
  openInCallbacks(): Array<OpenInCallback>;

  /** Forget every recorded open-in callback. A no-op on Android. */
  clearOpenInCallbacks(): void;

  /**
   * The next share's copy of attachment `attachmentIndex` (0-based, in request order) fails at
   * its first write with `ENOSPC`, mapped to `ioError` (message starts `Injected share copy
   * failure`), after the file is created and earlier attachments are copied. Consumed by the
   * first share reaching it.
   * @throws `invalidArgument` for a negative or non-integer index.
   */
  failNextShareCopy(attachmentIndex: number): void;

  /** Whether a `failNextShareCopy` arm is still pending. */
  readonly shareCopyFailureArmed: boolean;

  /**
   * The next share's byte estimate is `extraBytes` over its sources' sizes, as when a source
   * shrinks after measuring; an unknown total stays unknown. Consumed by the next estimate;
   * `reset()` clears it.
   * @throws `invalidArgument` for a negative or non-integer count.
   */
  overstateNextShareEstimate(extraBytes: number): void;

  /**
   * The next batch cleanup (`discard` of a failed, cancelled or declined share) fails `ioError`
   * and leaves the batch for a later sweep. One-shot.
   */
  failNextShareCleanup(): void;

  /** Whether a `failNextShareCleanup` arm is still pending. */
  readonly shareCleanupFailureArmed: boolean;

  /** Batch cleanups started since the last `reset()`, whether they failed or not. */
  readonly shareCleanupAttempts: number;

  /** Batch cleanups that failed since the last `reset()`, injected or real. */
  readonly shareCleanupFailures: number;

  /**
   * `Sharing.share` sheet presentation attempts since `reset()`, counted just before asking the
   * system, refused ones included. Process-wide and in memory; hook disposal resets it, and on
   * Android so does a replacement runtime creating its `Sharing` or `SharingTestHooks` root.
   * Dismissal does not clear it. Read after the request and its cleanup settle.
   */
  readonly sharePresentationAttempts: number;

  /**
   * `Sharing.openWith` presentation attempts since `reset()`, counted just before presenting
   * the open-with menu (iOS) or starting the viewer chooser (Android), refused ones included.
   * Same lifetime as `sharePresentationAttempts`.
   */
  readonly openInPresentationAttempts: number;

  /**
   * Bound, non-terminal sharing operations across every runtime in the process. A gauge:
   * `reset()` does not zero it, so a leak shows in the next test. Zero when idle.
   */
  readonly liveOperations: number;

  /**
   * Open-with sessions still owning a native controller and gate reservation. A gauge;
   * `reset()` does not zero it. Zero when idle.
   */
  readonly openInSessionsLive: number;

  /**
   * Access leases on open-with sources. iOS: one per source until its last copy is released,
   * so it outlives JS settlement while sending continues. Android: held until the originating
   * Activity returns, tracking `openInSessionsLive`. A gauge; `reset()` does not zero it. Zero
   * when idle.
   */
  readonly openInAccessLeases: number;

  /**
   * The next retention sweep (a share's own or `sweep(now)`) fails `ioError` before it
   * inspects any batch. One-shot.
   */
  failNextSweep(): void;

  /** Whether a `failNextSweep` arm is still pending. */
  readonly sweepFailureArmed: boolean;

  /**
   * What the library handed the OS for the last `Sharing.share` or `Sharing.openWith`, captured
   * where the presentation counters increment, or undefined since `reset()`. It records what the
   * library passed, never what the OS did. Same lifetime as `sharePresentationAttempts`.
   */
  readonly lastSharePresentation: SharePresentation | undefined;

  /**
   * Whether shares and opens keep what `lastSharePresentation` and `openInCallbacks()` read.
   * On once these hooks are created, so an app without them keeps nothing. Turning it off drops
   * what is kept; `reset()` leaves it.
   */
  recordsPresentations: boolean;

  /**
   * The next `Sharing.share` records and counts its presentation, then acts as if the OS
   * declined: no sheet or chooser, the batch is discarded, and it rejects `ioError`. One-shot.
   */
  declineNextSharePresentation(): void;

  /** Whether a `declineNextSharePresentation` arm is still pending. */
  readonly sharePresentationDeclineArmed: boolean;

  /**
   * iOS only: the next `Sharing.openWith` records and counts its presentation, then acts as if
   * `presentOpenInMenu` returned `false`: no menu, the session and reservation are released, and
   * it rejects `noHandler`. One-shot. Android throws `unsupportedScheme`.
   */
  failNextOpenInPresentation(): void;

  /** Whether a `failNextOpenInPresentation` arm is still pending. Always false on Android. */
  readonly openInPresentationFailureArmed: boolean;

  /**
   * iOS only: the next `Sharing.share` records and counts its presentation, takes the accepted
   * path with no sheet shown (record `presented`, 24-hour expiry), then gets a Print activity
   * completion with `completed: false` and an error, then the sheet's disappearance; it rejects
   * with the mapped error. One-shot. Android throws `unsupportedScheme`.
   */
  failNextActivityCompletion(): void;

  /** Whether a `failNextActivityCompletion` arm is still pending. Always false on Android. */
  readonly activityCompletionFailureArmed: boolean;

  /**
   * Android only: the next `Sharing.share` starts `component` (a flattened `ComponentName` such
   * as `com.pkg/.HarnessShareReceiver`) directly, with no chooser, and settles `handedOff` with
   * `activity` set to it. One-shot. iOS throws `unsupportedScheme`.
   * @throws `invalidArgument` for a string that is not a flattened component name.
   */
  scriptNextShareTarget(component: string): void;

  /** Whether a `scriptNextShareTarget` arm is still pending. Always false on iOS. */
  readonly shareTargetScripted: boolean;

  /** Release any hold, disarm every fault, end a simulated background and zero the counters. */
  reset(): void;
}
