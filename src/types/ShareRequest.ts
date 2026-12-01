import type { EntryReference } from "./EntryReference";

/** Internal share payload; cancellation and progress belong to the operation. */
export interface ShareRequest {
  /** Ordered, nonempty attachment batch, including repeated entries. */
  files: Array<EntryReference>;
  /** Optional accompanying text, passed unchanged to the recipient. */
  text?: string;
  /** Optional subject for recipients that support one. */
  subject?: string;
}
