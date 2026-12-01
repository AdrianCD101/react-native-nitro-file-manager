/**
 * The native creation request behind `File.create` and `Directory.create`. Not exported: callers
 * pass `FileCreateOptions` or `DirectoryCreateOptions`, which each hold only the flags their kind
 * honours.
 */
export interface CreateOptions {
  /**
   * Create missing parent directories rather than failing when a parent is absent.
   * @default false
   */
  intermediates?: boolean;

  /**
   * Succeed without changing an existing directory or its contents.
   * Applies only to directory creation; files still use `overwrite` for conflicts.
   * An entry of the opposite kind still causes an error.
   * @default false
   */
  idempotent?: boolean;

  /**
   * Allow replacing an existing file when creating a file; otherwise fail if it exists.
   * Ignored for directory creation; use `idempotent` to allow an existing directory.
   * Creation cannot replace an entry of the opposite kind.
   * @default false
   */
  overwrite?: boolean;
}
