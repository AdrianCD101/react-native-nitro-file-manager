// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
import type { BackgroundDownloadState } from "./BackgroundDownloadState";

/**
 * One background download the library still holds, as
 * {@linkcode NetworkClient.pendingBackgroundDownloads} lists it. A record stays until
 * {@linkcode NetworkClient.backgroundDownload} or
 * {@linkcode NetworkClient.attachBackgroundDownload} hands its outcome to the app.
 */
export interface BackgroundDownloadRecord {
  /** The id the app gave {@linkcode NetworkClient.backgroundDownload}. */
  id: string;
  /** The URL the download was started with. */
  url: string;
  /** Whether the download still runs, or which outcome waits. */
  state: BackgroundDownloadState;
}
