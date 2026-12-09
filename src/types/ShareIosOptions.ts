// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { ShareOptions } from "./ShareOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { ShareResult } from "./ShareResult";

/**
 * iOS-only share sheet settings for {@linkcode ShareOptions.ios}. Android checks the values the
 * same way, then ignores them.
 * @see {@linkcode ShareOptions.ios}
 */
export interface ShareIosOptions {
  /**
   * Activity types to hide from the share sheet, as `UIActivity.ActivityType` raw values such as
   * `"com.apple.UIKit.activity.AirDrop"` or `"com.apple.UIKit.activity.Print"`. These are the
   * identifiers iOS reports in {@linkcode ShareResult.activity}. A type the sheet would not offer
   * hides nothing, and an empty array excludes nothing.
   *
   * Every entry must be a string that is not blank and has no NUL character; otherwise the share
   * rejects `invalidArgument` on both platforms before any copy is prepared.
   */
  excludedActivityTypes?: Array<string>;
}
