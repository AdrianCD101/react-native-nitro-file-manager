/**
 * Test-only. Lifecycle of the single `SharingTestHooks` hold.
 *
 * - `idle`: nothing armed (initial, after `reset()` or after disarming).
 * - `armed`: the next share will park at the armed stage; none has reached it yet.
 * - `held`: a share is parked at the stage until `releaseHold()`.
 * - `released`: the last held share was released and continued.
 * - `timed-out`: the last held share waited past its timeout and failed with `ioError`.
 */
export type ShareHoldState = "idle" | "armed" | "held" | "released" | "timed-out";
