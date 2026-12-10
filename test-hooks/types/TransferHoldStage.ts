/**
 * Where a `NetworkTestHooks` transfer hold parks the next download or upload:
 * - `after-first-chunk`: after the first chunk is written or sent, and its progress update; an
 *   abort here wins.
 * - `before-settle`: after the file is in place or the reply arrived, before the final progress
 *   update and resolution; an abort here is ignored.
 */
export type TransferHoldStage = "after-first-chunk" | "before-settle";
