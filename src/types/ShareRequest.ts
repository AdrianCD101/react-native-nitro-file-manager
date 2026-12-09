import type { EntryReference } from "./EntryReference";

/** Internal share payload; cancellation and progress belong to the operation. */
export interface ShareRequest {
  /** Ordered, nonempty attachment batch, including repeated entries. */
  files: Array<EntryReference>;
  /** Optional accompanying text, passed unchanged to the recipient. */
  text?: string;
  /** Optional subject for recipients that support one. */
  subject?: string;
  /**
   * iOS activity types to hide from the share sheet; absent or nonempty, never empty. Android
   * ignores it. Optional because a required string array does not compile (ADR-0028).
   */
  iosExcludedActivityTypes?: Array<string>;
}
