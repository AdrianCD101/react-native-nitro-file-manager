import type { NativeProcessIdentity } from "./NativeProcessIdentity";

/**
 * Test-only (Android). The durable record a grant-release pass leaves when it parks at
 * the `PickerTestHooks` grant-release hold. It is written before the hold reads `held`,
 * so it survives the process being killed while the release is parked.
 */
export interface GrantReleaseHoldRecord {
  /** The parked grant record: the persisted tree or document root, spelled as `readPendingGrantReleases` lists it. */
  grantUri: string;
  /** The native process the release parked in. */
  process: NativeProcessIdentity;
}
