// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
import type { ByteProgress } from "./ByteProgress";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { DownloadOptions } from "./DownloadOptions";

/**
 * Options for {@linkcode NetworkClient.resumeDownload}. A resumed download keeps the destination
 * and `overwrite` of the download that made the resume data, and is always resumable.
 * @see {@linkcode DownloadOptions}
 */
export interface ResumeDownloadOptions {
  /**
   * A new URL for the same file, such as a re-signed one. When the file behind it has changed,
   * the download starts over.
   * @default the original URL
   */
  url?: string;
  /**
   * As {@linkcode DownloadOptions.headers}.
   * @default the original request's headers
   */
  headers?: Record<string, string>;
  /**
   * As {@linkcode DownloadOptions.signal}. An abort keeps the partial file and its resume data
   * again.
   */
  signal?: AbortSignal;
  /**
   * As {@linkcode DownloadOptions.onProgress}. `bytesDone` counts the bytes already in the
   * partial file, unless the download starts over.
   */
  onProgress?: (progress: ByteProgress) => void;
  /**
   * As {@linkcode DownloadOptions.onResumeData}, called once whether the download continues or
   * starts over. The new string holds the `url` and `headers` of this request, so store it in
   * place of the old one. It is not called when the partial file was already complete.
   */
  onResumeData?: (resumeData: string) => void;
}
