// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";

/**
 * The server's reply to a background upload, for any status, as
 * {@linkcode NetworkClient.backgroundUpload} and {@linkcode NetworkClient.attachBackgroundUpload}
 * resolve with it. Unlike `Network.upload`'s reply it has no body: the reply may arrive while
 * the app is not running, and only its status and headers are kept. The app checks `status`:
 * a resolved background upload means that a reply arrived, not that the server accepted it.
 */
export interface BackgroundUploadResult {
  /** The HTTP status code. */
  status: number;
  /** Response headers with lowercase names; a repeated header's values are joined with `, `. */
  headers: Record<string, string>;
}
