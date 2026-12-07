// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { UploadOptions } from "./UploadOptions";

/**
 * The server's reply to `Network.upload`, for any status: an error reply often has a body the
 * app needs. @see {@linkcode UploadOptions}
 */
export interface UploadResult {
  /** The HTTP status code. */
  status: number;
  /** Response headers with lowercase names; a repeated header's values are joined with `, `. */
  headers: Record<string, string>;
  /** The response body decoded as UTF-8; at most 16 MiB. */
  body: string;
}
