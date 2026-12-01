import type { HybridObject } from "react-native-nitro-modules";

/**
 * Internal ownership of one pick's terminal state. Created by the native Picker
 * root, never autolinked or exported from the package. Cancellation is ignored
 * after native completion; once an import is copying, accepted cancellation rejects the
 * pending pick after its staging is removed (ADR-0021).
 */
export interface PickerOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Cancel unfinished work; late provider results remain native-owned for cleanup. */
  cancel(): void;
}
