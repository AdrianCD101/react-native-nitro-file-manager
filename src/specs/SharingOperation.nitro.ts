import type { HybridObject } from "react-native-nitro-modules";

/** Internal single-use ownership of one share's preparation, presentation and settlement. */
export interface SharingOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Cancel preparation; ignored once native presentation has committed. */
  cancel(): void;
}
