// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { BackgroundTransferAndroidOptions } from "./BackgroundTransferAndroidOptions";

/**
 * The words of the notification Android shows for a background download or upload, for
 * {@linkcode BackgroundTransferAndroidOptions.notification}. Each given value must be a string that
 * is not blank and has no NUL character; otherwise the transfer rejects `invalidArgument` on both
 * platforms before anything starts.
 * @see {@linkcode BackgroundTransferAndroidOptions.notification}
 */
export interface BackgroundTransferNotificationOptions {
  /**
   * The notification's title for the whole transfer, in place of the file's name.
   * @default the destination file's name for a download, the source file's name for an upload
   */
  title?: string;
  /** A line under the title, such as what the file is. Omitted, the notification shows none. */
  description?: string;
}
