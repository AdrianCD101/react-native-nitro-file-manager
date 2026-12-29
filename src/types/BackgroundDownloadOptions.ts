// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { AttachBackgroundDownloadOptions } from "./AttachBackgroundDownloadOptions";
import type { BackgroundTransferAndroidOptions } from "./BackgroundTransferAndroidOptions";
import type { ByteProgress } from "./ByteProgress";

/**
 * Options for {@linkcode NetworkClient.backgroundDownload}.
 * @see {@linkcode AttachBackgroundDownloadOptions} for joining the download on a later launch.
 */
export interface BackgroundDownloadOptions {
  /**
   * A non-empty name for this download, passed to
   * {@linkcode NetworkClient.attachBackgroundDownload} on a later launch. It stays taken until
   * the download's outcome reaches the app.
   */
  id: string;
  /**
   * Request headers, for example an `Authorization` token. They are stored unencrypted in the
   * app's private storage until the download's outcome reaches the app. On Android a redirect to
   * another origin gets none of them; on iOS the system follows it and chooses the headers.
   */
  headers?: Record<string, string>;
  /**
   * Replace an existing file at the destination instead of failing `alreadyExists`. The old
   * file stays untouched until the download is complete.
   * @default false
   */
  overwrite?: boolean;
  /**
   * Download over a metered network, such as mobile data. With `false` the download waits for
   * an unmetered network.
   * @default true
   */
  allowMetered?: boolean;
  /**
   * Cancels the download: the transfer stops, its partial data is deleted and its record is
   * removed, then the promise rejects `cancelled`. A download that already finished resolves
   * anyway. An aborted signal starts nothing.
   */
  signal?: AbortSignal;
  /**
   * Updates about every 100 ms while the app runs, plus a final update before the promise
   * resolves. `totalBytes` is undefined when the server does not say how long the body is.
   * Nothing arrives after the promise settles.
   */
  onProgress?: (progress: ByteProgress) => void;
  /**
   * Android-only settings, such as the words of the download's notification. iOS checks the values
   * the same way, then ignores them.
   * @see {@linkcode BackgroundTransferAndroidOptions}
   */
  android?: BackgroundTransferAndroidOptions;
}
