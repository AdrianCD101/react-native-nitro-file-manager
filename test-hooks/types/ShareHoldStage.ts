/**
 * Test-only. Where an armed `SharingTestHooks.holdNextShare` parks the next share.
 *
 * - `before-first-read`: after the batch's `preparing` record is written (and the
 *   share's own retention sweep has run), before the first source byte is read.
 * - `before-presentation`: after every attachment is copied and the batch record
 *   reads `armed`, before the presentation commit. An abort here still wins.
 * - `after-presentation`: after the presentation commit and the platform's acceptance
 *   of the sheet, before the batch's expiry is persisted (the record still reads
 *   `armed`). An abort here is ignored; the share settles from the sheet once the
 *   hold is released. A timeout here fails the retention write, so the share rejects
 *   `ioError` after the sheet closes.
 */
export type ShareHoldStage = "before-first-read" | "before-presentation" | "after-presentation";
