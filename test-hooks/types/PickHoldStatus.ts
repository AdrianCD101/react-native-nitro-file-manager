import type { PickHoldStage } from "./PickHoldStage";
import type { PickHoldState } from "./PickHoldState";

/** Snapshot of the `PickerTestHooks` pick hold. */
export interface PickHoldStatus {
  state: PickHoldState;
  /** The armed or reached stage; undefined while `idle`. */
  stage?: PickHoldStage;
}
