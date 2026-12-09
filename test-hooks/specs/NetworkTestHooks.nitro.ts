import type { HybridObject } from "react-native-nitro-modules";

import type { TransferHoldStage } from "../types/TransferHoldStage";
import type { TransferNotificationInspection } from "../types/TransferNotificationInspection";

/**
 * Test-only one-shot transfer holds and background download and upload seams for the on-device
 * harness.
 * Import it from `react-native-nitro-file-manager/src/testing`.
 */
export interface NetworkTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * Park the next download or upload at `stage`. The transfer claims the hold when it starts.
   * A hold that times out rejects the transfer `ioError` unless it is past its commit.
   */
  holdNextTransfer(stage: TransferHoldStage, timeoutMs: number): void;
  /** Resolve once a transfer parks at `stage`; timeout rejects ioError, no armed hold invalidArgument. */
  awaitTransferHold(stage: TransferHoldStage, timeoutMs: number): Promise<void>;
  /** Release every armed or held transfer hold. Safe in finally. */
  releaseTransferHolds(): void;

  /**
   * Park the next background download at `stage`. The start claims the hold, so a foreground
   * transfer never takes it. `after-first-chunk` parks after the first progress update, with the
   * download `active`; `before-settle` parks after the file is in place, before the outcome is
   * stored or delivered. A hold that times out fails the download `ioError` unless it is past
   * its commit.
   */
  holdNextBackgroundDownload(stage: TransferHoldStage, timeoutMs: number): void;
  /** Resolve once a background download parks at `stage`; timeout rejects ioError, no armed hold invalidArgument. */
  awaitBackgroundDownloadHold(stage: TransferHoldStage, timeoutMs: number): Promise<void>;
  /** Release every armed or held background download hold. Safe in finally. */
  releaseBackgroundDownloadHolds(): void;

  /**
   * Report this device as one without background downloads, as Android below API 34 is, until
   * called with `false` or `resetBackgroundDownloads()`. It flips the same check the API level
   * decides.
   */
  setBackgroundDownloadsUnsupported(unsupported: boolean): void;

  /**
   * Behave as if the app were not the foreground app, until called with `false`,
   * `resetBackgroundDownloads()` or `resetBackgroundUploads()`: a background download or upload
   * start rejects `notForeground`, and Android schedules no job for a record that lost one.
   */
  simulateBackgroundApp(simulated: boolean): void;

  /**
   * Android only: behave as if the system denied this app user-initiated jobs (the
   * `RUN_USER_INITIATED_JOBS` app op), until called with `false`, `resetBackgroundDownloads()`
   * or `resetBackgroundUploads()`: `JobScheduler` refuses every background download and upload
   * job, and the library reads the app as one that cannot run user-initiated jobs, so a start in
   * the foreground rejects `permissionDenied`. iOS has no such jobs and throws `unsupportedScheme`.
   */
  denyUserInitiatedJobs(denied: boolean): void;

  /**
   * Drop every promise waiting on `id` without settling it, as a JS reload does. The download
   * goes on, and its outcome is stored until an attach.
   * @throws `notFound` when no download with `id` is active.
   */
  detachBackgroundDownloadWaiters(id: string): Promise<void>;

  /**
   * End the system's transfer of `id` the way a stop from outside does, leaving the record
   * `active`. Android cancels the scheduled job and resolves once the running attempt has
   * stopped, so the record has no job until the foreground app next uses `Network`. iOS cancels
   * the session task with resume data, as the system does, and resolves once the library has
   * handled that: it starts the transfer again, unless the cancelled transfer was itself a
   * restart that had received no byte.
   * @throws `notFound` when no download with `id` is active, or on iOS when it has no transfer.
   */
  dropBackgroundDownloadTransfer(id: string): Promise<void>;

  /**
   * Android only: run the notification's Cancel action for `id`, and resolve once the download
   * has ended. iOS shows no notification and rejects `unsupported`.
   * @throws `notFound` when no download with `id` is running.
   */
  pressBackgroundDownloadCancel(id: string): Promise<void>;

  /**
   * Android only: what the notification of the running background download `id` shows now. Not
   * `shown` when the system holds no notification for it, as when the app may not post
   * notifications. iOS shows no notification and rejects `unsupported`.
   * @throws `notFound` when no download with `id` is running.
   */
  backgroundDownloadNotification(id: string): Promise<TransferNotificationInspection>;

  /**
   * Cancel every background download, delete every record and partial file, release the
   * background download holds, and end `setBackgroundDownloadsUnsupported` and
   * `simulateBackgroundApp`. Promises still waiting are dropped unsettled.
   */
  resetBackgroundDownloads(): Promise<void>;

  /**
   * Park the next background upload attempt at `stage`. The attempt that reaches the stage
   * claims the hold, so a foreground transfer never takes it, and an attempt the library starts
   * again after a stop from outside can take one armed after the start. `after-first-chunk`
   * parks after the attempt's first progress update, `bytesDone: 0` with the snapshot
   * complete, before the attempt sends; `before-settle` parks after the reply arrived, before
   * the outcome is stored or delivered. A hold that times out fails the upload `ioError` unless
   * the reply has arrived.
   */
  holdNextBackgroundUpload(stage: TransferHoldStage, timeoutMs: number): void;
  /** Resolve once a background upload parks at `stage`; timeout rejects ioError, no armed hold invalidArgument. */
  awaitBackgroundUploadHold(stage: TransferHoldStage, timeoutMs: number): Promise<void>;
  /** Release every armed or held background upload hold. Safe in finally. */
  releaseBackgroundUploadHolds(): void;

  /**
   * Report this device as one without background uploads, as Android below API 34 is, until
   * called with `false` or `resetBackgroundUploads()`. It flips the same check the API level
   * decides.
   */
  setBackgroundUploadsUnsupported(unsupported: boolean): void;

  /**
   * Drop every promise waiting on the upload `id` without settling it, as a JS reload does.
   * The upload goes on, and its outcome is stored until an attach.
   * @throws `notFound` when no upload with `id` is active.
   */
  detachBackgroundUploadWaiters(id: string): Promise<void>;

  /**
   * End the system's transfer of the upload `id` the way a stop from outside does, leaving the
   * record `active`. Android cancels the scheduled job and resolves once the running attempt
   * has stopped, so the record has no job until the foreground app next uses `Network`. iOS
   * cancels the session task, as the system does, and resolves once the library has handled
   * that: it sends the snapshot again, unless the cancelled transfer was itself one it started
   * again that had sent no byte.
   * @throws `notFound` when no upload with `id` is active, or on iOS when it has no transfer.
   */
  dropBackgroundUploadTransfer(id: string): Promise<void>;

  /**
   * Android only: run the notification's Cancel action for the upload `id`, and resolve once
   * the upload has ended. iOS shows no notification and rejects `unsupported`.
   * @throws `notFound` when no upload with `id` is running.
   */
  pressBackgroundUploadCancel(id: string): Promise<void>;

  /**
   * Android only: what the notification of the running background upload `id` shows now, as
   * `backgroundDownloadNotification` reads a download's. iOS rejects `unsupported`.
   * @throws `notFound` when no upload with `id` is running.
   */
  backgroundUploadNotification(id: string): Promise<TransferNotificationInspection>;

  /** How many snapshots of background upload bodies the library holds, complete or not. */
  countBackgroundUploadSnapshots(): Promise<number>;

  /**
   * Cancel every background upload, delete every record and snapshot, release the background
   * upload holds, and end `setBackgroundUploadsUnsupported` and `simulateBackgroundApp`.
   * Promises still waiting are dropped unsettled.
   */
  resetBackgroundUploads(): Promise<void>;
}
