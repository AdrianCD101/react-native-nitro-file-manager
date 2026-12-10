import type { HybridObject } from "react-native-nitro-modules";

/**
 * Internal owner of one pick's terminal state, created by the Picker root. Cancellation after
 * native completion is ignored; during an import it rejects once staging is removed (ADR-0021).
 */
export interface PickerOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Cancel unfinished work; late provider results remain native-owned for cleanup. */
  cancel(): void;
}
