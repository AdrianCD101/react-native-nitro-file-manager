// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { BackgroundUploadRecord } from "./BackgroundUploadRecord";

/**
 * Where a background upload stands, as {@linkcode BackgroundUploadRecord.state} reports it.
 *
 * - `active`: the snapshot is being written, or the body is being sent or waits for the system
 *   to send it.
 * - `completed`: a reply arrived, whatever its status, and the outcome waits for an attach.
 * - `failed`: the upload ended with an error that waits for an attach.
 */
export type BackgroundUploadState = "active" | "completed" | "failed";
