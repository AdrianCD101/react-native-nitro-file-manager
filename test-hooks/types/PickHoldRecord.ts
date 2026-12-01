import type { NativeProcessIdentity } from "./NativeProcessIdentity";
import type { PickHoldStage } from "./PickHoldStage";

/**
 * Test-only (Android). The durable record a pick leaves when it parks at the
 * `PickerTestHooks` pick hold. It is written before the hold reads `held`, so it
 * survives the process being killed while the pick is parked.
 */
export interface PickHoldRecord {
  /** The stage the pick parked at. */
  stage: PickHoldStage;
  /**
   * The copy-mode import's request id: the name of its folder under
   * `importStagingDirectory`, and under `importPublishedDirectory` once published.
   * Undefined at `dismissal`, before any import exists.
   */
  requestId?: string;
  /** The native process the pick parked in. */
  process: NativeProcessIdentity;
}
