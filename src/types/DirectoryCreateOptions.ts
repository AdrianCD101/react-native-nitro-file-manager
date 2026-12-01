// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { Directory } from "../Directory";

/** Controls creation by {@linkcode Directory.create}. */
export interface DirectoryCreateOptions {
  /**
   * Create missing parent directories rather than failing when a parent is absent.
   * @default false
   */
  intermediates?: boolean;

  /**
   * Succeed without changing an existing directory or its contents, rather than failing with
   * `alreadyExists`. A file at the location still fails.
   * @default false
   */
  idempotent?: boolean;
}
