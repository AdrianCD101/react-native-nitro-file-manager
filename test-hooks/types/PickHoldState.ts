/**
 * Lifecycle of a `PickerTestHooks` hold:
 * - `idle`: nothing armed (initially, after `reset()` or after disarming).
 * - `armed`: the next matching request will park; none has reached it yet.
 * - `held`: a request is parked until released.
 * - `released`: the last held request was released and continued.
 * - `timed-out`: the last held request waited past its timeout.
 */
export type PickHoldState = "idle" | "armed" | "held" | "released" | "timed-out";
