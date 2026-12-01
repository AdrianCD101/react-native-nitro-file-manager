/**
 * Test-only (Android). The picker registry's committed generation, read from
 * app-private storage.
 */
export interface PickerCommittedRegistry {
  /** Tokens of the committed registrations, sorted, spelled as `Picker.persist` returns them. */
  registrations: Array<string>;
  /**
   * Grant records that no registration references, sorted by their root URI: release
   * obligations a recovery pass still owes. A record stays here while a live holder
   * defers its release, and after a process dies before the release.
   */
  pendingGrantReleases: Array<string>;
}
