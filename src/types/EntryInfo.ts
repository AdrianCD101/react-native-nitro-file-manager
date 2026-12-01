/**
 * A metadata snapshot returned by {@linkcode FileSystemEntry.info} or
 * {@linkcode Directory.listInfo}; it does not update automatically.
 * URI strings do not retain access grants. Keep the picked or restored entry
 * while using its URI or descendants.
 */
export interface EntryInfo {
  /** Entry URI at the time of the snapshot. File/asset directory URIs end in `/`; SAF URIs retain their document spelling. */
  readonly uri: string;

  /**
   * The entry's name, as {@linkcode FileSystemEntry.basename} reports it: the last path
   * component, decoded, or a provider's display name for an Android `content://` document,
   * whose URI does not hold its name. Use it to label {@linkcode Directory.listInfo} rows.
   */
  readonly basename: string;

  /** Whether the entry exists at the time of the snapshot. */
  readonly exists: boolean;

  /** Whether the entry represents a directory, including a not-yet-created directory. */
  readonly isDirectory: boolean;

  /** File length in bytes; absent for directories, missing files, or unavailable metadata. Never a recursive directory size. */
  readonly size?: number;

  /** MIME type when known, including filename inference for missing files; absent for directories or unknown types. */
  readonly type?: string;

  /** Last modification time in milliseconds since the Unix epoch; absent when missing or unavailable. */
  readonly modificationTime?: number;
}
