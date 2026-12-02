// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { DownloadOptions } from "./DownloadOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { HashOptions } from "./HashOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { RelocationOptions } from "./RelocationOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { ResumeDownloadOptions } from "./ResumeDownloadOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { UploadOptions } from "./UploadOptions";

/**
 * How far a request has got, delivered through {@linkcode HashOptions.onProgress},
 * {@linkcode RelocationOptions.onProgress} and the `onProgress` of {@linkcode DownloadOptions},
 * {@linkcode ResumeDownloadOptions} and {@linkcode UploadOptions}.
 */
export interface ByteProgress {
  /**
   * Bytes read so far by a hash, written so far by a copy or a download, or sent so far by an
   * upload. Never goes down.
   */
  bytesDone: number;
  /**
   * The source's size in bytes as the request opened it, or for a folder copy the total of its
   * files' sizes; undefined when any size is unknown, such as some provider files and
   * compressed Android assets. For a download, the length the server announced, counting bytes
   * a resume already had; undefined without one. For an upload, the whole request body. For a
   * share, the sum of its attachments' sizes before copying. In the final update a known total
   * equals `bytesDone`, even if the source changed size during the request.
   */
  totalBytes?: number;
}
