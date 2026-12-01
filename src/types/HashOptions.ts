import type { ByteProgress } from "./ByteProgress";

/** Options for {@linkcode File.hash}. */
export interface HashOptions {
  /** Stops soon, at the next step; rejects `cancelled` after native resources close. */
  signal?: AbortSignal;
  /**
   * Updates about every 100 ms, plus one final update when the hash succeeds, where
   * `bytesDone` equals `totalBytes` when the total is known. No update arrives after the
   * promise settles, whether it resolved, was cancelled or failed.
   */
  onProgress?: (progress: ByteProgress) => void;
}
