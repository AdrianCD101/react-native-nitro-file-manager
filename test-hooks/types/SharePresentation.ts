import type { SharePresentationItem } from "./SharePresentationItem";
import type { SharePresentationKind } from "./SharePresentationKind";

/** What the library handed the OS for one `Sharing.share` or `Sharing.openWith` request. */
export interface SharePresentation {
  kind: SharePresentationKind;
  /** The attachments in request order. Text and subject are never items. */
  items: Array<SharePresentationItem>;
  /** iOS: attachments plus one for `text`, if any. Android: attachments; text rides an extra. */
  activityItemCount: number;
  text?: string;
  subject?: string;
  /**
   * iOS: whether the first attachment was wrapped in a subject item source. Always false on
   * Android, where the subject is `EXTRA_SUBJECT`.
   */
  subjectWrapped: boolean;
  /** Android only: the intent action (`android.intent.action.SEND`, `SEND_MULTIPLE`, `VIEW`). */
  intentAction?: string;
  /** Android only: the intent MIME type (the wildcard type when the batch mixes types). */
  intentType?: string;
  /**
   * iOS only: the activity types the share sheet hides, in request order. Undefined when none
   * were given and for `Sharing.openWith`.
   */
  excludedActivityTypes?: Array<string>;
}
