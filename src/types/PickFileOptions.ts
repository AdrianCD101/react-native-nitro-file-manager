import type { Directory } from "../Directory";
import type { PickMode } from "./PickMode";

/** Options for `Picker.pickFile` and `Picker.pickFiles`. */
export interface PickFileOptions {
  /**
   * MIME types the chooser offers, such as `image/*` or `application/pdf`. Omit for any file.
   * Each entry must be `type/subtype` or `type/*`; anything else throws `invalidArgument`.
   * Unsupported filters reject before UI. Filtered selections with an unknown,
   * generic, or mismatching type reject `invalidArgument`. This checks source
   * metadata, not file contents. An empty array is equivalent to omitting the filter.
   */
  types?: Array<string>;

  /**
   * Where the chooser opens. A hint the platform may ignore. Android uses a
   * previously picked directory or a Directory created from FileSystem's public
   * `downloadDirectory`, `dcimDirectory`, `picturesDirectory`, `moviesDirectory`
   * or `musicDirectory` URI. The hint does not grant access to that directory.
   */
  initialDirectory?: Directory;

  /**
   * Whether to copy the file into the cache or open it in place; see {@linkcode PickMode}.
   * @default 'copy'
   */
  mode?: PickMode;

  /**
   * Cancel picking or importing with a `cancelled` FileSystemError. An already
   * aborted signal shows no chooser. While the chooser is on screen and nothing is
   * copied yet, an abort rejects at once; the chooser may close later. Once a copy-mode
   * import has started copying, the abort rejects only after the import has removed
   * its partial files, so a retry starts clean. Native completion wins against a later
   * abort. Dismissing the chooser itself remains a normal empty result.
   */
  signal?: AbortSignal;

  /**
   * Called once when the chooser closes with a selection and before the first copy starts,
   * with the number of selected files. Never called on dismissal or with `mode: 'open'`.
   */
  onImportStart?: (count: number) => void;
}
