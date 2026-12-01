/**
 * Test-only. Where an armed `PickerTestHooks.holdNextPick` parks the next pick.
 *
 * - `dismissal`: after the chooser has delivered its result (or, for a scripted
 *   selection, in place of the visible chooser) and before the request continues.
 *   While parked, a scripted selection keeps the shared presentation gate, as a
 *   chooser that is still on screen would. The hold is released, and the gate freed,
 *   before the result is used.
 * - `beforeCopy`: an import (copy mode) has created its staging area and no
 *   destination file has been opened yet. An abort wakes the parked import, which
 *   removes its staging and then rejects `cancelled`.
 * - `beforeCommit`: every destination file is written and the request is about to
 *   publish. An abort here still wins, and wakes the import as at `beforeCopy`.
 * - `afterCommit`: the import is published and the request can no longer be
 *   cancelled; the promise has not resolved yet.
 * - `beforeCleanup`: an import failure is decided but not yet reported, and
 *   request-owned output has not been removed. The caller hears of the failure only
 *   after cleanup.
 *
 * Only copy-mode imports pass `beforeCopy`, `beforeCommit`, `afterCommit` and
 * `beforeCleanup`. Arming one for an open-mode pick, a directory pick or an export
 * parks nothing and the request ends the hold as a failure only through the caller's
 * own timeout.
 */
export type PickHoldStage =
  | "dismissal"
  | "beforeCopy"
  | "beforeCommit"
  | "afterCommit"
  | "beforeCleanup";
