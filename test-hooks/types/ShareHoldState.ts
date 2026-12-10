/**
 * Lifecycle of the `SharingTestHooks` hold:
 * - `idle`: nothing armed (initially, after `reset()` or after disarming).
 * - `armed`: the next share will park at the armed stage; none has reached it yet.
 * - `held`: a share is parked until `releaseHold()`.
 * - `released`: the last held share was released and continued.
 * - `timed-out`: the last held share failed `ioError` past its timeout.
 */
export type ShareHoldState = "idle" | "armed" | "held" | "released" | "timed-out";
