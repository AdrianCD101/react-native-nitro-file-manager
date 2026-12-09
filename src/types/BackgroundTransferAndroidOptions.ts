// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { NetworkClient } from "../NetworkClient";
import type { BackgroundTransferNotificationOptions } from "./BackgroundTransferNotificationOptions";

/**
 * Android-only settings for {@linkcode NetworkClient.backgroundDownload} and
 * {@linkcode NetworkClient.backgroundUpload}. iOS checks the values the same way, then ignores
 * them: it shows no notification for a background transfer.
 * @see {@linkcode BackgroundTransferNotificationOptions}
 */
export interface BackgroundTransferAndroidOptions {
  /**
   * The words of the notification Android shows while the transfer runs. They are stored with the
   * transfer, so they stay when the app is killed or the system runs the job again. They do not
   * follow a later change of the device's language.
   */
  notification?: BackgroundTransferNotificationOptions;
}
