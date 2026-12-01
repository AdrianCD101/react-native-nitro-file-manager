/**
 * How a picked file is handed to the app.
 *
 * - `copy`: the file is copied into the app's cache and the returned `File` is that
 *   copy, an ordinary `file://` entry with no access restrictions. The default.
 * - `open`: the returned `File` is the original document where it lives, so edits
 *   are visible to the app that owns it. On iOS the location is security-scoped and
 *   stops being reachable after the app restarts unless it is persisted with
 *   `Picker.persist`.
 *
 * Both platforms honor the same ownership semantics. Cache copies can be evicted
 * by the OS; move important imports into durable app storage.
 * @see {@linkcode PickFileOptions.mode}
 */
export type PickMode = "copy" | "open";
