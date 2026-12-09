/**
 * Test-only. What the Android notification of a background download or upload shows, read from
 * the system's active notifications through `NetworkTestHooks.backgroundDownloadNotification`
 * and `NetworkTestHooks.backgroundUploadNotification`.
 */
export interface TransferNotificationInspection {
  /** Whether the system holds a posted notification for the transfer. */
  shown: boolean;
  /** Its title; undefined when not shown. */
  title?: string;
  /** Its line under the title, the caller's `description`; undefined when it has none or is not shown. */
  description?: string;
  /**
   * Where its progress bar stands, from 0 to 100. Undefined while the bar is indeterminate, as
   * before the first progress update, or when not shown.
   */
  percent?: number;
}
