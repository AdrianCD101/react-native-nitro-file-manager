import type { Directory } from "../Directory";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { PickerClient } from "../PickerClient";

/** Options for {@linkcode PickerClient.exportFile}. */
export interface ExportFileOptions {
  /**
   * The filename the chooser proposes for the destination. Must be a single path
   * component: an empty name, `.`, `..`, a separator, or a control character throws
   * `invalidArgument` before any UI appears. The user can still change the name.
   * @default The source file's basename.
   */
  suggestedName?: string;

  /**
   * Where the chooser opens. A hint the platform may ignore. Android uses a
   * previously picked directory or a Directory created from FileSystem's public
   * `downloadDirectory`, `dcimDirectory`, `picturesDirectory`, `moviesDirectory`
   * or `musicDirectory` URI. The hint does not grant access to that directory.
   */
  initialDirectory?: Directory;

  /**
   * Cancel the export with a `cancelled` FileSystemError. An already aborted
   * signal shows no chooser. On Android, an abort while the file is copied into the
   * chosen destination rejects only after the export has tried to remove that partial
   * destination.
   * Native completion wins against a later abort: an abort after the destination is
   * written cannot undo it. Dismissing the chooser itself remains a normal
   * `undefined` result.
   */
  signal?: AbortSignal;
}
