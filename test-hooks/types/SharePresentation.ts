import type { SharePresentationItem } from "./SharePresentationItem";
import type { SharePresentationKind } from "./SharePresentationKind";

/**
 * Test-only. What the library handed the OS for one `Sharing.share` or `Sharing.openWith`
 * request, captured where the presentation counters increment, so it is recorded even
 * when the OS then refuses or is told to decline. Read through
 * `SharingTestHooks.lastSharePresentation`.
 */
export interface SharePresentation {
  kind: SharePresentationKind;
  /** The attachments in request order. Text and subject are never items. */
  items: Array<SharePresentationItem>;
  /**
   * How many activity items the OS received. iOS: attachments plus one for `text`, when
   * supplied. Android: attachments (the `EXTRA_STREAM` and clip entries); text rides an extra.
   */
  activityItemCount: number;
  /** The text as handed over, or undefined when none was supplied. */
  text?: string;
  /** The subject as handed over, or undefined when none was supplied. */
  subject?: string;
  /**
   * iOS: whether the first attachment was wrapped in a subject-bearing item source (which
   * adds no item). Always false on Android, where the subject is `EXTRA_SUBJECT`.
   */
  subjectWrapped: boolean;
  /** Android only: the intent action (`android.intent.action.SEND`, `SEND_MULTIPLE`, `VIEW`). */
  intentAction?: string;
  /** Android only: the intent MIME type (the wildcard type when the batch mixes types). */
  intentType?: string;
  /**
   * iOS only: the activity types the share sheet was told to hide, read back from the sheet in
   * request order. Undefined when none were given, for `Sharing.openWith`, and always on Android.
   */
  excludedActivityTypes?: Array<string>;
}
