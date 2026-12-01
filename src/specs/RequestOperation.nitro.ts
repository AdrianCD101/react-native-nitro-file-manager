import type { HybridObject } from "react-native-nitro-modules";

/** Internal one-request cancellation arbiter. Native alone decides cancel versus commit. */
export interface RequestOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  cancel(): void;
}
