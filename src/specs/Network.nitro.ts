import type { HybridObject } from "react-native-nitro-modules";

import type { BackgroundDownloadRecord } from "../types/BackgroundDownloadRecord";
import type { BackgroundDownloadRequest } from "../types/BackgroundDownloadRequest";
import type { BackgroundUploadRecord } from "../types/BackgroundUploadRecord";
import type { BackgroundUploadRequest } from "../types/BackgroundUploadRequest";
import type { BackgroundUploadResult } from "../types/BackgroundUploadResult";
import type { ByteProgress } from "../types/ByteProgress";
import type { DownloadRequest } from "../types/DownloadRequest";
import type { EntryReference } from "../types/EntryReference";
import type { ResumeDownloadRequest } from "../types/ResumeDownloadRequest";
import type { UploadRequest } from "../types/UploadRequest";
import type { UploadResult } from "../types/UploadResult";
import type { File } from "./File.nitro";
import type { TransferOperation } from "./TransferOperation.nitro";

/**
 * Downloads into and uploads from the filesystem over plain HTTP (ADR-0024). A root separate
 * from `FileSystemFactory`, so an app that never transfers never loads URLSession or OkHttp.
 * A redirect to another origin (scheme, host or port) gets none of the caller's headers: a
 * download follows it without them, and an upload stops there. For iOS background transfers, the
 * system follows redirects itself. Certificates are validated and platform idle timeouts apply.
 * Native code keeps a started transfer alive until it settles.
 */
export interface Network extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Internal transfer-scoped cancellation arbiter. */
  createOperation(): TransferOperation;

  /**
   * GET `url` into `destination`, a File (the exact target) or a Directory (named from
   * `Content-Disposition`, then the last URL path segment, then `download`). The body goes to a
   * partial file beside the target, swapped in when complete. A resumable download calls
   * `onResumeData` once the partial file is open, before any progress.
   */
  download(
    operation: TransferOperation,
    url: string,
    destination: EntryReference,
    request: DownloadRequest,
    onProgress?: (progress: ByteProgress) => void,
    onResumeData?: (resumeData: string) => void,
  ): Promise<File>;

  /**
   * Continue a resumable download from its partial file with `Range` and `If-Range`. It calls
   * `onResumeData` as `download` does, whether it continues or starts over.
   */
  resumeDownload(
    operation: TransferOperation,
    resumeData: string,
    request: ResumeDownloadRequest,
    onProgress?: (progress: ByteProgress) => void,
    onResumeData?: (resumeData: string) => void,
  ): Promise<File>;

  /** Delete the partial file resume data names; nothing happens when it is already gone. */
  discardResumeData(resumeData: string): Promise<void>;

  /** Send `source`'s bytes to `url` and resolve with the reply for any status. */
  upload(
    operation: TransferOperation,
    source: EntryReference,
    url: string,
    request: UploadRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<UploadResult>;

  /** Whether this device can run background downloads: iOS, and Android from API 34 (ADR-0032). */
  readonly supportsBackgroundDownloads: boolean;

  /**
   * Start a download the system carries on after the app is suspended or killed, under the
   * app's `request.id`. Its record is stored before the transfer begins.
   */
  backgroundDownload(
    operation: TransferOperation,
    url: string,
    destination: EntryReference,
    request: BackgroundDownloadRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<File>;

  /** One record per background download whose outcome has not reached JS yet. */
  pendingBackgroundDownloads(): Promise<Array<BackgroundDownloadRecord>>;

  /**
   * Settle with the stored or live outcome of the background download `id`, then forget its
   * record. An operation that is already cancelled cancels an active download.
   */
  attachBackgroundDownload(
    operation: TransferOperation,
    id: string,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<File>;

  /** Whether this device can run background uploads: iOS, and Android from API 34 (ADR-0036). */
  readonly supportsBackgroundUploads: boolean;

  /**
   * Start an upload the system carries on after the app is suspended or killed, under the app's
   * `request.id`. Its record is stored first; writing the snapshot of the request body is the
   * upload's first step. Resolves with the reply's status and headers for any status.
   */
  backgroundUpload(
    operation: TransferOperation,
    source: EntryReference,
    url: string,
    request: BackgroundUploadRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<BackgroundUploadResult>;

  /** One record per background upload whose outcome has not reached JS yet. */
  pendingBackgroundUploads(): Promise<Array<BackgroundUploadRecord>>;

  /**
   * Settle with the stored or live outcome of the background upload `id`, then forget its
   * record. An operation that is already cancelled cancels an active upload.
   */
  attachBackgroundUpload(
    operation: TransferOperation,
    id: string,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<BackgroundUploadResult>;
}
