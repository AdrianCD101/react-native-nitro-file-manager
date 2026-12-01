import type { Directory } from "../Directory";

/** Options for `Picker.pickDirectory`. */
export interface PickDirectoryOptions {
  /**
   * Where the chooser opens. A hint the platform may ignore. Android uses a
   * previously picked directory or a Directory created from FileSystem's public
   * `downloadDirectory`, `dcimDirectory`, `picturesDirectory`, `moviesDirectory`
   * or `musicDirectory` URI. The hint does not grant access to that directory.
   */
  initialDirectory?: Directory;

  /**
   * Cancel with a `cancelled` FileSystemError. A pre-aborted signal shows no chooser.
   * Normal chooser dismissal resolves `undefined`; a late abort cannot undo success.
   */
  signal?: AbortSignal;
}
