import type { EntryReference } from "./EntryReference";

/** The native form of `ExportFileOptions`; the `Picker` root unwraps the initial directory. */
export interface ExportFileRequest {
  suggestedName?: string;
  initialDirectory?: EntryReference;
}
