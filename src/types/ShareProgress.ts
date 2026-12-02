import type { ByteProgress } from "./ByteProgress";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { ShareOptions } from "./ShareOptions";

/**
 * Aggregate preparation progress delivered through {@linkcode ShareOptions.onProgress}.
 * `bytesDone` counts bytes copied into share storage across the entire batch, and `totalBytes`
 * is the sum of the attachments' sizes as their metadata gives them before copying, undefined
 * when any size is unknown. As in other progress, the final update sets a known `totalBytes` to
 * `bytesDone`.
 */
export interface ShareProgress extends ByteProgress {
  /** Number of attachments whose preparation has finished. */
  filesDone: number;
  /** Number of requested attachments, including repeated entries. */
  totalFiles: number;
}
