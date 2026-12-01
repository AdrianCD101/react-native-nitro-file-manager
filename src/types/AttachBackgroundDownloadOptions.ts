// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { BackgroundDownloadOptions } from "./BackgroundDownloadOptions";
import type { ByteProgress } from "./ByteProgress";

/**
 * Options for {@linkcode NetworkClient.attachBackgroundDownload}.
 * @see {@linkcode BackgroundDownloadOptions} for starting the download.
 */
export interface AttachBackgroundDownloadOptions {
  /**
   * Cancels a download that is still running, as {@linkcode BackgroundDownloadOptions.signal}
   * does. A signal that is already aborted cancels it too. A download that already finished
   * resolves anyway, and a stored failure still rejects with its own code.
   */
  signal?: AbortSignal;
  /**
   * As {@linkcode BackgroundDownloadOptions.onProgress}. `bytesDone` counts the bytes received
   * before the attach.
   */
  onProgress?: (progress: ByteProgress) => void;
}
