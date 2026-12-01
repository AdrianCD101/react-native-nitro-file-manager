import type { Directory } from "../Directory";
import type { File } from "../File";
import type { WatchEventType } from "./WatchEventType";

/**
 * A change delivered to a `FileSystemEntry.watch` listener.
 * @see {@linkcode WatchEventType}
 */
export interface WatchEvent {
  /** What happened. */
  type: WatchEventType;

  /**
   * The entry that changed. For a watched file this is always the file. For a
   * watched directory it is the child that appeared, changed, or vanished, or the
   * directory itself when it changed in a way that did not add or remove a child.
   * For `renamed` it is the entry's location before the move.
   */
  target: File | Directory;

  /**
   * For `renamed`, the entry's location after the move, when both halves of the
   * move happened inside the watched directory within one debounce window.
   * Currently set only on Android; iOS reports such a move as `deleted` then `created`.
   */
  newTarget?: File | Directory;
}
