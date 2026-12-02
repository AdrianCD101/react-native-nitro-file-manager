/** Test-only pause points in a local move. Removal stages require a non-empty tree. */
export type MoveHoldStage =
  | "after-rename"
  | "before-destination-removal"
  | "during-destination-removal"
  | "during-source-removal";
