/**
 * Test-only. What the Android notification of a background download or upload shows, read from
 * the system's active notifications through `NetworkTestHooks.backgroundDownloadNotification`
 * and `NetworkTestHooks.backgroundUploadNotification`.
 */
export interface TransferNotificationReadback {
  /** Whether the system holds a posted notification for the transfer. */
  shown: boolean;
  /** Its title; undefined when not shown. */
  title?: string;
  /** Its line under the title; undefined when it has none or is not shown. */
  text?: string;
}
