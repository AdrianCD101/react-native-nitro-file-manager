/** What the Android notification of a background download or upload shows. */
export interface TransferNotificationInspection {
  /** Whether the system holds a posted notification for the transfer. */
  shown: boolean;
  /** Its title; undefined when not shown. */
  title?: string;
  /** The caller's `description` line; undefined when it has none or is not shown. */
  description?: string;
  /** Progress 0 to 100; undefined while indeterminate (before the first update) or not shown. */
  percent?: number;
}
