/** The native form of `FileCreateOptions` and `DirectoryCreateOptions`. */
export interface CreateOptions {
  /**
   * Create missing parent directories rather than failing when a parent is absent.
   * @default false
   */
  intermediates?: boolean;

  /**
   * Directory creation only: succeed without changing an existing directory. A file there still
   * fails.
   * @default false
   */
  idempotent?: boolean;

  /**
   * File creation only: replace an existing file rather than failing. A directory there still
   * fails.
   * @default false
   */
  overwrite?: boolean;
}
