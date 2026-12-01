/**
 * The kind of change a watcher observed.
 *
 * - `created`: a child appeared in a watched directory.
 * - `modified`: the watched file's contents changed, a child's contents changed
 *   (Android only), or a watched directory changed without a child appearing or vanishing.
 * - `deleted`: the watched entry or a child was removed.
 * - `renamed`: the watched entry was moved, or a child was moved within the watched directory.
 *
 * @see {@linkcode WatchEvent.type}
 */
export type WatchEventType = "created" | "modified" | "deleted" | "renamed";
