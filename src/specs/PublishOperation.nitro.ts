import type { HybridObject } from "react-native-nitro-modules";

/** Internal terminal arbiter for a single publish. Late cancellation cannot undo success. */
export interface PublishOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  cancel(): void;
}
