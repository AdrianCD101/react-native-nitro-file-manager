import type { WatchEventType } from "./WatchEventType";

/**
 * One change as reported by the native `FileSystemWatcher`. The JS layer turns
 * it into a `WatchEvent` whose targets are `File` and `Directory` objects.
 */
export interface WatchChange {
  /** What happened. */
  type: WatchEventType;
  /** URI of the entry that changed: the watched entry itself or a child of a watched directory. */
  uri: string;
  /** Whether that entry is a directory. Directory URIs end in `/`. */
  isDirectory: boolean;
  /** For a paired `renamed`, the URI the entry moved to. */
  newUri?: string;
  /** Whether the entry at `newUri` is a directory. */
  newIsDirectory?: boolean;
}
