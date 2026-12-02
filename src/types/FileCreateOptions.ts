// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";
import type { EntryCreateOptions } from "./EntryCreateOptions";

/** Controls creation by {@linkcode File.create}. */
export interface FileCreateOptions extends EntryCreateOptions {
  /**
   * Truncate an existing file to empty rather than failing with `alreadyExists`. A directory at
   * the location still fails.
   * @default false
   */
  overwrite?: boolean;
}
