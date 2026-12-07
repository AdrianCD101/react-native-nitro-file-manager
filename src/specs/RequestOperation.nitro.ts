import type { HybridObject } from "react-native-nitro-modules";

/** Internal one-request cancellation arbiter. Native alone decides cancel versus commit. */
export interface RequestOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  cancel(): void;
  /** Final byte count, set before a request with progress resolves successfully. */
  readonly finalBytesDone: number | undefined;
  /** The final total, when the request knew the total. */
  readonly finalTotalBytes: number | undefined;
}
