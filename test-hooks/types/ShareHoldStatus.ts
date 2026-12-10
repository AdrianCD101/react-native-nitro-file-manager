import type { ShareHoldStage } from "./ShareHoldStage";
import type { ShareHoldState } from "./ShareHoldState";

/** Snapshot of the `SharingTestHooks` hold. */
export interface ShareHoldStatus {
  state: ShareHoldState;
  /** The armed or reached stage; undefined while `idle`. */
  stage?: ShareHoldStage;
  /** The share-cache batch the held share owns; set from `held` onwards. */
  batchId?: string;
}
