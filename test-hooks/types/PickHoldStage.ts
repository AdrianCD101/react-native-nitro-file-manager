/**
 * Where `PickerTestHooks.holdNextPick` parks the next pick:
 * - `dismissal`: after the chooser's result (for a scripted selection, in place of the chooser),
 *   before the request continues; a parked scripted selection keeps the presentation gate.
 * - `beforeCopy`: staging made, no destination open; an abort cleans up, then rejects `cancelled`.
 * - `beforeCommit`: every file written, before publishing; an abort still wins.
 * - `afterCommit`: published and no longer cancellable, before the promise resolves.
 * - `beforeCleanup`: a failure decided but unreported, before request-owned output is removed.
 *
 * Only copy-mode imports pass the last four; arming one for anything else parks nothing.
 */
export type PickHoldStage =
  | "dismissal"
  | "beforeCopy"
  | "beforeCommit"
  | "afterCommit"
  | "beforeCleanup";
