// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { ShareResult } from "./ShareResult";

/**
 * Outcome of sharing files or opening an original in another app.
 *
 * - `handed-off`: the user chose a target and the platform reported the activity
 *   completed for sharing, or began a document handoff for opening (iOS).
 *   Android reports the chooser selection broadcast for both operations.
 * - `dismissed`: the sheet closed without a completed activity, including backing
 *   out of a chosen activity such as Print then Cancel on iOS.
 *
 * Neither value means the recipient stored or delivered the files.
 * @see {@linkcode ShareResult.outcome}
 */
export type ShareOutcome = "handed-off" | "dismissed";
