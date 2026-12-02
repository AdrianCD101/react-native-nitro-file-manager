/**
 * Test-only pause points in a local move. `before-rename` parks after the destination check,
 * before the rename. Removal stages require a non-empty tree.
 */
export type MoveHoldStage =
  | "before-rename"
  | "after-rename"
  | "before-destination-removal"
  | "during-destination-removal"
  | "during-source-removal";
