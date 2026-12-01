// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { FileSystemEntry } from "../FileSystemEntry";
import type { ByteProgress } from "./ByteProgress";

/** Options for {@linkcode FileSystemEntry.copy} and {@linkcode FileSystemEntry.move}. */
export interface RelocationOptions {
  /**
   * Replace an existing entry at the resolved destination rather than failing.
   * @default false
   */
  overwrite?: boolean;

  /**
   * Stop a copy soon, at its next chunk or folder entry, and reject `cancelled` after cleanup.
   * A completed copy stays completed. A move stops only before its rename starts, or while it
   * copies to another volume or backend; once it starts removing its source, it finishes.
   */
  signal?: AbortSignal;

  /**
   * Updates about every 100 ms, plus one final update when the copy succeeds, where
   * `bytesDone` equals `totalBytes` when the total is known. A folder copy first walks the
   * source tree for its total, so its first update already carries it. No update arrives after
   * the promise settles, whether it resolved, was cancelled or failed.
   * A move reports only while it copies to another volume or backend, and sends its final update
   * after removing the source. A move that is one rename never calls it.
   */
  onProgress?: (progress: ByteProgress) => void;
}
