import type { ByteProgress } from "./ByteProgress";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { ShareOptions } from "./ShareOptions";

/**
 * Aggregate preparation progress delivered through {@linkcode ShareOptions.onProgress}.
 * `bytesDone` counts bytes copied into share storage across the entire batch.
 */
export interface ShareProgress extends ByteProgress {
  /**
   * Source-metadata estimate in bytes for the entire batch, made before copying; undefined when
   * any size is unavailable. Unlike other progress, the final update does not correct it to
   * `bytesDone`, so the two can differ if a source changed size during preparation.
   */
  totalBytes?: number;
  /** Number of attachments whose preparation has finished. */
  filesDone: number;
  /** Number of requested attachments, including repeated entries. */
  totalFiles: number;
}
