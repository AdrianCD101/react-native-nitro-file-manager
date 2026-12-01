import type { EntryReference } from "./EntryReference";
import type { PickMode } from "./PickMode";

/** The native form of `PickFileOptions`; the `Picker` root unwraps the initial directory. */
export interface PickFileRequest {
  types?: Array<string>;
  initialDirectory?: EntryReference;
  mode?: PickMode;
}
