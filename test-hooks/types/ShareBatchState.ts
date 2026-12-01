/**
 * Test-only. A share-cache batch's persisted retention record (`.lease`).
 *
 * - `preparing`: preparation started; any later sweep removes it.
 * - `armed`: every copy is ready and a handoff may already have happened; a
 *   sweep grants a fresh 24-hour grace period.
 * - `presented`: presentation was accepted; `expiresAt` holds the exact expiry.
 *   A handoff does not rewrite the record, so a handed-off batch reads `presented`.
 * - `unrecorded`: the batch directory has no record; any later sweep removes it.
 */
export type ShareBatchState = "preparing" | "armed" | "presented" | "unrecorded";
