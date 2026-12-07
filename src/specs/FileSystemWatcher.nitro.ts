import type { HybridObject } from "react-native-nitro-modules";

import type { WatchChange } from "../types/WatchChange";
import type { WatcherListenerSubscription } from "../types/WatcherListenerSubscription";

/**
 * An active observation of one file or directory, created by `FileSystemEntry.watch`.
 * Watching starts at creation. Nothing but the JS object keeps a watcher alive:
 * collecting it cancels the observation and releases the descriptor, so callers
 * that want events must hold the object and should call {@linkcode FileSystemWatcher.stop}
 * when done.
 */
export interface FileSystemWatcher extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * `true` until {@linkcode FileSystemWatcher.stop} is called or the watched entry is
   * deleted or moved, after which no further changes are delivered.
   */
  readonly isActive: boolean;

  /** Stop observing and release native resources. Safe to call more than once. */
  stop(): void;

  /**
   * Receive coalesced changes. When the watched entry itself is deleted or moved, the
   * listener receives that change and the watcher stops. Nothing is delivered after
   * `stop()` or after the subscription is removed.
   */
  addOnChangeListener(listener: (change: WatchChange) => void): WatcherListenerSubscription;
}
