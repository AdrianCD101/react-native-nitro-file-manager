/**
 * Where `SharingTestHooks.holdNextShare` parks the next share:
 * - `before-first-read`: after the `preparing` record and the share's own sweep, before any read.
 * - `before-presentation`: every attachment copied and the record `armed`, before the
 *   presentation commit; an abort still wins.
 * - `after-presentation`: after the commit and the sheet's acceptance, before the expiry is
 *   persisted; an abort is ignored, and a timeout fails the retention write, so the share
 *   rejects `ioError` after the sheet closes.
 */
export type ShareHoldStage = "before-first-read" | "before-presentation" | "after-presentation";
