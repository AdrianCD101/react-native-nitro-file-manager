import type { HybridObject } from "react-native-nitro-modules";

import type { TransferHoldStage } from "../types/TransferHoldStage";
import type { TransferNotificationInspection } from "../types/TransferNotificationInspection";

/**
 * Test-only transfer holds and background transfer seams.
 * Import from `react-native-nitro-file-manager/src/testing`.
 */
export interface NetworkTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * Park the next download or upload at `stage`. A timed-out hold rejects it `ioError` unless
   * past its commit.
   */
  holdNextTransfer(stage: TransferHoldStage, timeoutMs: number): void;
  /**
   * Resolve once a transfer parks at `stage`. Rejects `ioError` on timeout and `invalidArgument`
   * with no armed hold.
   */
  awaitTransferHold(stage: TransferHoldStage, timeoutMs: number): Promise<void>;
  /** Release every armed or held transfer hold. Safe in `finally`. */
  releaseTransferHolds(): void;

  /**
   * Park the next background download at `stage`; foreground transfers never take it.
   * `after-first-chunk` parks after the first progress update; `before-settle` after the file is
   * in place, before the outcome is stored. A timed-out hold fails it `ioError` unless past its
   * commit.
   */
  holdNextBackgroundDownload(stage: TransferHoldStage, timeoutMs: number): void;
  /** Resolve once a background download parks at `stage`. Rejects as `awaitTransferHold` does. */
  awaitBackgroundDownloadHold(stage: TransferHoldStage, timeoutMs: number): Promise<void>;
  /** Release every armed or held background download hold. Safe in `finally`. */
  releaseBackgroundDownloadHolds(): void;

  /** Report background downloads unsupported, as below Android API 34, until `false` or a reset. */
  setBackgroundDownloadsUnsupported(unsupported: boolean): void;

  /**
   * Act as a background app until `false` or a reset: background starts reject `notForeground`,
   * and Android schedules no job for a record that lost one.
   */
  simulateBackgroundApp(simulated: boolean): void;

  /**
   * Android only: deny the `RUN_USER_INITIATED_JOBS` app op until `false` or a reset, so a
   * background download or upload start rejects `permissionDenied`. iOS throws `unsupportedScheme`.
   */
  denyUserInitiatedJobs(denied: boolean): void;

  /**
   * Drop every promise waiting on `id` unsettled, as a JS reload does; the download goes on.
   * @throws `notFound` when no download with `id` is active.
   */
  detachBackgroundDownloadWaiters(id: string): Promise<void>;

  /**
   * End the system transfer of `id` as an outside stop does, leaving the record `active`.
   * Android resolves once the attempt stopped, with no job until the foreground app next uses
   * `Network`. iOS resolves once the library handled the stop: it restarts from resume data,
   * unless the stopped transfer was a restart that had received no byte.
   * @throws `notFound` when no download with `id` is active, or on iOS when it has no transfer.
   */
  dropBackgroundDownloadTransfer(id: string): Promise<void>;

  /**
   * Android only: run the notification's Cancel action for `id`; resolves once the download ended.
   * iOS rejects `unsupported`.
   * @throws `notFound` when no download with `id` is running.
   */
  pressBackgroundDownloadCancel(id: string): Promise<void>;

  /**
   * Android only: the notification of the running download `id`; not `shown` when the system
   * holds none, as when the app may not post notifications. iOS rejects `unsupported`.
   * @throws `notFound` when no download with `id` is running.
   */
  backgroundDownloadNotification(id: string): Promise<TransferNotificationInspection>;

  /**
   * Cancel every background download, delete records and partial files, release holds, and end
   * `setBackgroundDownloadsUnsupported` and `simulateBackgroundApp`. Waiting promises stay
   * unsettled.
   */
  resetBackgroundDownloads(): Promise<void>;

  /**
   * Park the next background upload attempt at `stage`; foreground transfers never take it, and
   * a restarted attempt can take one armed after the start. `after-first-chunk` parks at
   * `bytesDone: 0` with the snapshot complete; `before-settle` after the reply, before the outcome
   * is stored. A timed-out hold fails it `ioError` unless the reply has arrived.
   */
  holdNextBackgroundUpload(stage: TransferHoldStage, timeoutMs: number): void;
  /** Resolve once a background upload parks at `stage`. Rejects as `awaitTransferHold` does. */
  awaitBackgroundUploadHold(stage: TransferHoldStage, timeoutMs: number): Promise<void>;
  /** Release every armed or held background upload hold. Safe in `finally`. */
  releaseBackgroundUploadHolds(): void;

  /** Report background uploads unsupported, as below Android API 34, until `false` or a reset. */
  setBackgroundUploadsUnsupported(unsupported: boolean): void;

  /**
   * Drop every promise waiting on upload `id` unsettled, as a JS reload does; the upload goes on.
   * @throws `notFound` when no upload with `id` is active.
   */
  detachBackgroundUploadWaiters(id: string): Promise<void>;

  /**
   * End the system transfer of upload `id` as an outside stop does, leaving the record `active`.
   * Android resolves once the attempt stopped, with no job until the foreground app next uses
   * `Network`. iOS resolves once the library handled the stop: it sends the snapshot again,
   * unless the stopped transfer was a restart that had sent no byte.
   * @throws `notFound` when no upload with `id` is active, or on iOS when it has no transfer.
   */
  dropBackgroundUploadTransfer(id: string): Promise<void>;

  /**
   * Android only: run the notification's Cancel action for upload `id`; resolves once it ended.
   * iOS rejects `unsupported`.
   * @throws `notFound` when no upload with `id` is running.
   */
  pressBackgroundUploadCancel(id: string): Promise<void>;

  /**
   * Android only: the notification of the running upload `id`, as `backgroundDownloadNotification`.
   * iOS rejects `unsupported`.
   * @throws `notFound` when no upload with `id` is running.
   */
  backgroundUploadNotification(id: string): Promise<TransferNotificationInspection>;

  /** How many background upload snapshots the library holds, complete or not. */
  countBackgroundUploadSnapshots(): Promise<number>;

  /**
   * Cancel every background upload, delete records and snapshots, release holds, and end
   * `setBackgroundUploadsUnsupported` and `simulateBackgroundApp`. Waiting promises stay unsettled.
   */
  resetBackgroundUploads(): Promise<void>;
}
