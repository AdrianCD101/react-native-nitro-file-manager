// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { ShareOptions } from "./ShareOptions";

/** Aggregate preparation progress delivered through {@linkcode ShareOptions.onProgress}. */
export interface ShareProgress {
  /** Bytes copied into share storage across the entire batch. */
  bytesCopied: number;
  /** Source-metadata estimate in bytes; undefined when any size is unavailable. */
  totalBytes?: number;
  /** Number of attachments whose preparation has finished. */
  filesCopied: number;
  /** Number of requested attachments, including repeated entries. */
  totalFiles: number;
}
