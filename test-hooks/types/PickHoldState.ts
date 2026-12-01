/**
 * Test-only. Lifecycle of the single `PickerTestHooks` pick hold.
 *
 * - `idle`: nothing armed (initial, after `reset()` or after disarming).
 * - `armed`: the next pick will park at the armed stage; none has reached it yet.
 * - `held`: a pick is parked at the stage until `releasePickHold()`.
 * - `released`: the last held pick was released and continued.
 * - `timed-out`: the last held pick waited past its timeout and failed with `ioError`.
 */
export type PickHoldState = "idle" | "armed" | "held" | "released" | "timed-out";
