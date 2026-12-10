/**
 * Whether each side of a parked relocation, source and resolved destination, holds scoped or
 * provider access. Both are `false` for sandbox entries.
 */
export interface RelocationHoldAccess {
  sourceAccess: boolean;
  destinationAccess: boolean;
}
