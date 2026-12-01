// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { BackgroundDownloadRecord } from "./BackgroundDownloadRecord";

/**
 * Where a background download stands, as {@linkcode BackgroundDownloadRecord.state} reports it.
 *
 * - `active`: the transfer is running, or waiting for the system to run it.
 * - `completed`: the file is in place and the outcome waits for an attach.
 * - `failed`: the download ended with an error that waits for an attach.
 */
export type BackgroundDownloadState = "active" | "completed" | "failed";
