/**
 * Test-only. What a relocation parked at the `PickerTestHooks` relocation hold had
 * captured: whether each side's native access snapshot holds effective scoped or
 * provider access. Both are `false` for sandbox entries, which need none.
 */
export interface RelocationHoldAccess {
  /** Whether the source snapshot holds effective scoped or provider access. */
  sourceAccess: boolean;
  /** Whether the resolved destination snapshot holds effective scoped or provider access. */
  destinationAccess: boolean;
}
