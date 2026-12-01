/**
 * Test-only. Where an armed `NetworkTestHooks.holdNextTransfer` parks the next download or upload.
 *
 * - `after-first-chunk`: after the first body chunk is written to the partial file, or sent,
 *   and its progress update. An abort here wins.
 * - `before-settle`: after a download's file is in place, or an upload's reply has arrived,
 *   before the final progress update and the resolution. An abort here is ignored.
 */
export type TransferHoldStage = "after-first-chunk" | "before-settle";
