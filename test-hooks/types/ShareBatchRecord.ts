import type { ShareBatchState } from "./ShareBatchState";

/** One share-cache batch, read from native persistence. */
export interface ShareBatchRecord {
  /** The batch directory name (a UUID). */
  id: string;
  /** The batch directory, as a `file://` URI ending in `/`. */
  uri: string;
  state: ShareBatchState;
  /** Epoch milliseconds when the batch becomes removable; only for `presented`. */
  expiresAt?: number;
  /** Whether this process pins the batch against sweeps; pins are in memory, so relaunch unpins. */
  pinned: boolean;
  /** Numbered attachment directories in the batch. */
  itemCount: number;
  /** Epoch milliseconds of the batch directory's last modification. */
  modifiedAt: number;
}
