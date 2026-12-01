// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { BackgroundUploadOptions } from "./BackgroundUploadOptions";
import type { ByteProgress } from "./ByteProgress";

/**
 * Options for {@linkcode NetworkClient.attachBackgroundUpload}.
 * @see {@linkcode BackgroundUploadOptions} for starting the upload.
 */
export interface AttachBackgroundUploadOptions {
  /**
   * Cancels an upload that is still running, as {@linkcode BackgroundUploadOptions.signal}
   * does. A signal that is already aborted cancels it too. An upload whose reply has arrived
   * resolves anyway, and a stored failure still rejects with its own code.
   */
  signal?: AbortSignal;
  /** As {@linkcode BackgroundUploadOptions.onProgress}, from the attempt that is running. */
  onProgress?: (progress: ByteProgress) => void;
}
