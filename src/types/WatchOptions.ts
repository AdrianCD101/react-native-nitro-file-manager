import type { WatchEventType } from "./WatchEventType";

/**
 * Tuning for `FileSystemEntry.watch`. Both settings are applied natively, before
 * events cross to JavaScript.
 */
export interface WatchOptions {
  /**
   * Window in milliseconds within which rapid changes to the same entry are
   * coalesced into one event. `0` delivers every change immediately.
   * @default 100
   */
  debounceMs?: number;

  /**
   * Deliver only these event types. Omit to receive every type. Filtering never
   * keeps a watcher alive: it still stops when the watched entry is deleted or
   * moved, even when that event is filtered out.
   */
  events?: Array<WatchEventType>;
}
