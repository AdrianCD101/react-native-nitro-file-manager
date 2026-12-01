import type { EntryReference } from "./EntryReference";

/** The native form of `PickDirectoryOptions`; the `Picker` root unwraps the initial directory. */
export interface PickDirectoryRequest {
  initialDirectory?: EntryReference;
}
