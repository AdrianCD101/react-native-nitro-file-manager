// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
import type { ByteProgress } from "./ByteProgress";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { ResumeDownloadOptions } from "./ResumeDownloadOptions";

/**
 * Options for {@linkcode NetworkClient.download}.
 * @see {@linkcode ResumeDownloadOptions} for continuing a download that kept its partial file.
 */
export interface DownloadOptions {
  /** Request headers, for example an `Authorization` token. A resume sends them again unless it gets new ones. */
  headers?: Record<string, string>;
  /**
   * Replace an existing file at the destination instead of rejecting `alreadyExists`. The old
   * file stays untouched until the download is complete.
   * @default false
   */
  overwrite?: boolean;
  /**
   * Keep the bytes received so far when the download stops early. An abort then rejects
   * `cancelled` and a dropped connection `networkError`, and once a 2xx reply arrived, which
   * makes the partial file, both errors carry `FileSystemError.resumeData` for
   * `Network.resumeDownload`. On Android a picked document without its folder has no room for a
   * partial file, so `resumable` rejects `invalidArgument` for one. The partial file belongs to
   * the app from then on: resume it, or delete it with `Network.discardResumeData`.
   * Without it, a stopped or failed download deletes its partial file before it rejects.
   * @default false
   */
  resumable?: boolean;
  /**
   * Stops the download soon. It rejects `cancelled` once its cleanup has finished. A download
   * that already finished resolves anyway. An aborted signal starts nothing. For a deadline,
   * pass `AbortSignal.timeout(ms)` where the runtime provides it.
   */
  signal?: AbortSignal;
  /**
   * Updates about every 100 ms, plus a final update before the promise resolves. `totalBytes`
   * is undefined when the server does not say how long the body is. Nothing arrives after the
   * promise settles.
   */
  onProgress?: (progress: ByteProgress) => void;
}
