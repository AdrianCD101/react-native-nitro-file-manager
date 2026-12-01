// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
import type { ByteProgress } from "./ByteProgress";
import type { UploadBody } from "./UploadBody";
import type { UploadMethod } from "./UploadMethod";

/** Options for {@linkcode NetworkClient.upload}. */
export interface UploadOptions {
  /**
   * The HTTP method.
   * @default "POST"
   */
  method?: UploadMethod;
  /** Request headers, for example an `Authorization` token. */
  headers?: Record<string, string>;
  /**
   * How the file travels: as the whole body, or as the file part of a multipart form.
   * @default { type: "binary" }
   */
  body?: UploadBody;
  /**
   * The file's content type: the `Content-Type` header of a binary body, or the file part's type
   * in a multipart body.
   * @default the file's `type`, then `application/octet-stream`
   */
  mimeType?: string;
  /**
   * Stops the upload soon; it rejects `cancelled`. An upload whose reply has arrived resolves
   * anyway. An aborted signal starts nothing. For a deadline, pass `AbortSignal.timeout(ms)`
   * where the runtime provides it.
   */
  signal?: AbortSignal;
  /**
   * Bytes sent, about every 100 ms, plus a final update before the promise resolves.
   * `totalBytes` is the whole request body, multipart framing included. Nothing arrives after
   * the promise settles.
   */
  onProgress?: (progress: ByteProgress) => void;
}
