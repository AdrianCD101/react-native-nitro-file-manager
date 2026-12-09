// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { AttachBackgroundUploadOptions } from "./AttachBackgroundUploadOptions";
import type { BackgroundTransferAndroidOptions } from "./BackgroundTransferAndroidOptions";
import type { ByteProgress } from "./ByteProgress";
import type { UploadBody } from "./UploadBody";
import type { UploadMethod } from "./UploadMethod";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { UploadOptions } from "./UploadOptions";

/**
 * Options for {@linkcode NetworkClient.backgroundUpload}: the options of
 * {@linkcode NetworkClient.upload}, with an `id` and `allowMetered`.
 * @see {@linkcode AttachBackgroundUploadOptions} for joining the upload on a later launch.
 */
export interface BackgroundUploadOptions {
  /**
   * The name the app gives this upload, a non-empty string. The app passes it to
   * {@linkcode NetworkClient.attachBackgroundUpload} on a later launch. It stays taken until the
   * upload's outcome reaches the app. Upload ids are apart from download ids: a background
   * upload and a background download may have the same id.
   */
  id: string;
  /**
   * Upload over a metered network, such as mobile data. With `false` the upload waits for an
   * unmetered network.
   * @default true
   */
  allowMetered?: boolean;
  /**
   * The HTTP method.
   * @default "POST"
   */
  method?: UploadMethod;
  /**
   * Request headers, for example an `Authorization` token. They are stored unencrypted in the
   * app's private storage until the upload's outcome reaches the app. The server can receive
   * the same request more than once, so an app that needs one effect per upload sends a header
   * its server can recognise, such as an idempotency key.
   */
  headers?: Record<string, string>;
  /**
   * How the file travels, as {@linkcode UploadOptions.body}: as the whole body, or as the file
   * part of a multipart form.
   * @default { type: "binary" }
   */
  body?: UploadBody;
  /**
   * The file's content type, as {@linkcode UploadOptions.mimeType}.
   * @default the file's `type`, then `application/octet-stream`
   */
  mimeType?: string;
  /**
   * Cancels the upload: the transfer stops, its snapshot and its record are removed, then the
   * promise rejects `cancelled`. An upload whose reply has arrived resolves anyway. An aborted
   * signal starts nothing.
   */
  signal?: AbortSignal;
  /**
   * Bytes of the request body sent, multipart framing included, about every 100 ms while the
   * app runs, plus a final update before the promise resolves. The first update,
   * `bytesDone: 0` with the body's total, comes once the library's snapshot of the body is
   * complete: from then on the file may change or be deleted. When the body is sent again,
   * `bytesDone` starts again from zero. Nothing arrives after the promise settles.
   */
  onProgress?: (progress: ByteProgress) => void;
  /**
   * Android-only settings, such as the words of the upload's notification. iOS checks the values
   * the same way, then ignores them.
   * @see {@linkcode BackgroundTransferAndroidOptions}
   */
  android?: BackgroundTransferAndroidOptions;
}
