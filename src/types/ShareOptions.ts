// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { SharingClient } from "../SharingClient";
import type { ShareIosOptions } from "./ShareIosOptions";
import type { ShareProgress } from "./ShareProgress";

/** Accompanying content and preparation settings for {@linkcode SharingClient.share}. */
export interface ShareOptions {
  /**
   * Text accompanying the required file attachments. Recipients may ignore text
   * when files are attached. Omitted means no additional text item.
   */
  text?: string;
  /** Subject for recipients that support one, such as email apps. */
  subject?: string;
  /**
   * Cancel before presentation starts. Accepted abort rejects promptly with
   * `cancelled`; native cleanup may continue. Aborting after presentation has
   * started has no effect and does not dismiss the sheet or recall attachments.
   */
  signal?: AbortSignal;
  /**
   * Preparation-only notifications, approximately every 100 ms plus a final
   * update. Unknown byte totals stay undefined. Notifications are informational:
   * presentation does not wait for this callback to run or return.
   */
  onProgress?: (progress: ShareProgress) => void;
  /**
   * iOS-only share sheet settings, such as activity types to hide. Android checks the values the
   * same way, then ignores them.
   * @see {@linkcode ShareIosOptions}
   */
  ios?: ShareIosOptions;
}
