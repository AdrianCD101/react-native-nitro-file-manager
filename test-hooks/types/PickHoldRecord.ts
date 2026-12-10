import type { NativeProcessIdentity } from "./NativeProcessIdentity";
import type { PickHoldStage } from "./PickHoldStage";

/**
 * Android only: the durable record a pick leaves at the pick hold, written before it reads
 * `held` so it survives a kill.
 */
export interface PickHoldRecord {
  stage: PickHoldStage;
  /** The import's folder under the staging, then published, directory; undefined at `dismissal`. */
  requestId?: string;
  /** The native process the pick parked in. */
  process: NativeProcessIdentity;
}
