// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { Directory } from "../Directory";
import type { EntryCreateOptions } from "./EntryCreateOptions";

/** Controls creation by {@linkcode Directory.create}. */
export interface DirectoryCreateOptions extends EntryCreateOptions {
  /**
   * Succeed without changing an existing directory or its contents, rather than failing with
   * `alreadyExists`. A file at the location still fails.
   * @default false
   */
  idempotent?: boolean;
}
