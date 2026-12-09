import type { MultipartRequest } from "./MultipartRequest";
import type { UploadMethod } from "./UploadMethod";

/**
 * Native background upload options; the JS wrapper connects the signal and the progress
 * callback. A body without `multipart` is the file's bytes alone.
 */
export interface BackgroundUploadRequest {
  id: string;
  allowMetered?: boolean;
  method?: UploadMethod;
  headers?: Record<string, string>;
  multipart?: MultipartRequest;
  mimeType?: string;
  /** The Android notification's title, already checked. iOS ignores it. */
  androidNotificationTitle?: string;
  /** The Android notification's line under the title, already checked. iOS ignores it. */
  androidNotificationDescription?: string;
}
