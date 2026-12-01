import type { ShareBatchState } from "./ShareBatchState";

/** Test-only. One share-cache batch as read from native persistence. */
export interface ShareBatchRecord {
  /** The batch directory name (a UUID). */
  id: string;
  /** The batch directory, as a `file://` URI ending in `/`. */
  uri: string;
  state: ShareBatchState;
  /** Epoch milliseconds when the batch becomes removable; only for `presented`. */
  expiresAt?: number;
  /**
   * Whether this process protects the batch from sweeps right now: an active
   * preparation or session, an open provider read, or a share whose source file
   * lives in this batch. Pins are in memory, so a relaunch starts unpinned.
   */
  pinned: boolean;
  /** Numbered attachment directories in the batch. */
  itemCount: number;
  /** Epoch milliseconds of the batch directory's last modification. */
  modifiedAt: number;
}
