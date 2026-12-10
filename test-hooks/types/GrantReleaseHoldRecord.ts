import type { NativeProcessIdentity } from "./NativeProcessIdentity";

/**
 * Android only: the durable record a grant-release pass leaves at its hold, written before it
 * reads `held` so it survives a kill.
 */
export interface GrantReleaseHoldRecord {
  /** The persisted tree or document root, spelled as `readPendingGrantReleases` lists it. */
  grantUri: string;
  /** The native process the release parked in. */
  process: NativeProcessIdentity;
}
