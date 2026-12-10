/**
 * Options for {@linkcode Directory.getSize}, {@linkcode Directory.list} and
 * {@linkcode Directory.listInfo}.
 */
export interface CancelOptions {
  /** Stops soon, at the next entry; rejects `cancelled` after native resources close. */
  signal?: AbortSignal;
}
