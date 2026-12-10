/**
 * A share-cache batch's persisted retention record (`.lease`):
 * - `preparing`: preparation started; any later sweep removes it.
 * - `armed`: copies are ready and a handoff may have happened; a sweep grants 24 hours' grace.
 * - `presented`: accepted, with the expiry in `expiresAt`; a handed-off batch also reads this.
 * - `unrecorded`: no record; any later sweep removes it.
 */
export type ShareBatchState = "preparing" | "armed" | "presented" | "unrecorded";
