import type { NitroFileManagerMediaKind } from "./NitroFileManagerMediaKind";

/**
 * The native form of `PickMediaOptions` and `PickMediaFilesOptions`; the `Picker` root keeps the
 * listener and the signal in JavaScript. Prefixed for the same reason as
 * {@linkcode NitroFileManagerMediaKind}.
 */
export interface NitroFileManagerPickMediaRequest {
  kinds?: Array<NitroFileManagerMediaKind>;
  limit?: number;
  androidRequestLocation?: boolean;
}
