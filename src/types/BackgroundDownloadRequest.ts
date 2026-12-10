/**
 * Native background download options; the JS wrapper connects the signal and the progress
 * callback.
 */
export interface BackgroundDownloadRequest {
  id: string;
  headers?: Record<string, string>;
  overwrite?: boolean;
  allowMetered?: boolean;
  /** The Android notification's title, already checked. iOS ignores it. */
  androidNotificationTitle?: string;
  /** The Android notification's line under the title, already checked. iOS ignores it. */
  androidNotificationDescription?: string;
}
