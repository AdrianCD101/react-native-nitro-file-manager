import type { HybridObject } from "react-native-nitro-modules";

/**
 * Internal arbiter for one transfer. Native alone decides cancel versus commit (ADR-0001), and
 * records what its rejection carries, since a rejection reaches JS only as a message.
 */
export interface TransferOperation extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  cancel(): void;
  /** The HTTP status of an `httpError` rejection. */
  readonly httpStatus: number | undefined;
  /** Resume data for the partial file a rejected resumable download kept. */
  readonly resumeData: string | undefined;
}
