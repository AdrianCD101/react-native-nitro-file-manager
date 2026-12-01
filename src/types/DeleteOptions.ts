/** Controls missing-entry handling for `FileSystemEntry.remove`. */
export interface DeleteOptions {
  /**
   * Succeed when the entry is already absent. Other failures still reject.
   * @default false
   */
  idempotent?: boolean;
}
