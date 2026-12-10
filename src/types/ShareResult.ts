// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { SharingClient } from "../SharingClient";
import type { ShareOutcome } from "./ShareOutcome";

/**
 * Outcome reported when {@linkcode SharingClient.share} or {@linkcode SharingClient.openWith}
 * resolves.
 */
export interface ShareResult {
  /** Handoff or dismissal; see {@linkcode ShareOutcome}. Never delivery. */
  outcome: ShareOutcome;
  /**
   * Platform identifier of the chosen target when known: the iOS application
   * bundle ID for `open`, the iOS activity type for `share`
   * (for example `com.apple.DocumentManagerUICore.SaveToFiles`) or the Android
   * flattened component name (for example
   * `com.google.android.gm/.ComposeActivityGmailExternal`). Undefined for a
   * dismissal, and on Android when the chooser does not report the component.
   */
  activity?: string;
}
