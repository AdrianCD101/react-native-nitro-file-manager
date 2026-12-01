// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";

/** Controls creation by {@linkcode File.create}. */
export interface FileCreateOptions {
  /**
   * Create missing parent directories rather than failing when a parent is absent.
   * @default false
   */
  intermediates?: boolean;

  /**
   * Truncate an existing file to empty rather than failing with `alreadyExists`. A directory at
   * the location still fails.
   * @default false
   */
  overwrite?: boolean;
}
