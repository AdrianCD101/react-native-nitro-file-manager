import type { HybridObject } from "react-native-nitro-modules";

import type { EntryReference } from "../types/EntryReference";
import type { ShareProgress } from "../types/ShareProgress";
import type { ShareRequest } from "../types/ShareRequest";
import type { ShareResult } from "../types/ShareResult";
import type { SharingOperation } from "./SharingOperation.nitro";

/** Internal root behind the public SharingClient and its JS-only AbortSignal binding. */
export interface Sharing extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Open an original file in another app; no staged copy or recipient-read guarantee. */
  open(file: EntryReference): Promise<ShareResult>;
  /** Create a single-use operation; no I/O or presentation. */
  createOperation(): SharingOperation;
  /**
   * Prepare owned attachments and present; the result reports handoff or dismissal, not delivery.
   */
  share(
    operation: SharingOperation,
    request: ShareRequest,
    onProgress?: (progress: ShareProgress) => void,
  ): Promise<ShareResult>;
}
