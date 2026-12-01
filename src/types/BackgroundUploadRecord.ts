// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
import type { BackgroundUploadState } from "./BackgroundUploadState";

/**
 * One background upload the library still holds, as
 * {@linkcode NetworkClient.pendingBackgroundUploads} lists it. A record stays until
 * {@linkcode NetworkClient.backgroundUpload} or {@linkcode NetworkClient.attachBackgroundUpload}
 * hands its outcome to the app.
 */
export interface BackgroundUploadRecord {
  /** The id the app gave {@linkcode NetworkClient.backgroundUpload}. */
  id: string;
  /** The URL the upload was started with. */
  url: string;
  /** Whether the upload still runs, or which outcome waits. */
  state: BackgroundUploadState;
}
