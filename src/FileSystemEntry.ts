import { guard, guardAsync } from "./internal/guard";
import { relocateEntry } from "./internal/listedEntries";
import { nativeEntryOf } from "./internal/nativeEntries";
import {
  createRequestOperation,
  withAbortSignal,
  withRequestProgress,
} from "./internal/requestOperation";
import { requireNoNul } from "./internal/requireNoNul";
import type { DeleteOptions } from "./types/DeleteOptions";
import type { EntryCreateOptions } from "./types/EntryCreateOptions";
import type { EntryInfo } from "./types/EntryInfo";
import type { RelocationOptions } from "./types/RelocationOptions";
import type { WatchEvent } from "./types/WatchEvent";
import type { WatchOptions } from "./types/WatchOptions";
import { WatchSubscription } from "./WatchSubscription";

/**
 * A location in the filesystem, which may or may not exist yet. The concrete
 * kinds are `File` and `Directory`; `Directory.list` and
 * `FileSystem.entry` return them as a union discriminated by
 * {@linkcode FileSystemEntry.isDirectory}.
 *
 * Metadata access and creation are synchronous; operations that scale with
 * contents return promises. Every failure is a `FileSystemError`:
 * synchronous methods throw it and promise-returning methods reject with it.
 * Await each mutation before starting another operation on the same location.
 */
export abstract class FileSystemEntry {
  protected constructor() {}

  /** Current URI, updated after a successful {@linkcode FileSystemEntry.move} or {@linkcode FileSystemEntry.rename}. File/asset directories end in `/`; SAF keeps its document URI. */
  get uri(): string {
    return nativeEntryOf(this).uri;
  }

  /** File or directory name without a trailing `/`; provider-backed entries use their display name. */
  get basename(): string {
    return nativeEntryOf(this).basename;
  }

  /** Whether an entry of this kind currently exists at {@linkcode FileSystemEntry.uri}. */
  get exists(): boolean {
    return nativeEntryOf(this).exists;
  }

  /** Whether this object is a `Directory`, even before it is created. Narrows the union returned by listings. */
  abstract get isDirectory(): boolean;

  /** Last modification time in milliseconds since the Unix epoch, or `undefined` when missing or unavailable. */
  get modificationTime(): number | undefined {
    return nativeEntryOf(this).modificationTime;
  }

  /** Containing directory URI, or `undefined` at a root or for a generic content document. File/asset directories end in `/`; SAF keeps its document URI. */
  get parentUri(): string | undefined {
    return nativeEntryOf(this).parentUri;
  }

  /**
   * Create an empty file or directory synchronously. {@linkcode File.create} and
   * {@linkcode Directory.create} also take the option that decides an existing entry.
   * @param options Missing parents; see {@linkcode EntryCreateOptions}.
   * @throws {FileSystemError} `notFound` when a parent is missing, `alreadyExists` on conflict, `permissionDenied` for read-only locations.
   */
  abstract create(options?: EntryCreateOptions): void;

  /**
   * Read a metadata snapshot synchronously without traversing directory contents.
   * A missing entry reports `exists: false`; an entry of the other kind throws.
   * Includes file MIME when known; directories have no size or MIME type.
   */
  info(): EntryInfo {
    return guard(() => nativeEntryOf(this).info());
  }

  /**
   * Delete this entry, recursively removing directory contents.
   * @param options Set `idempotent` to resolve when the entry is already missing; see {@linkcode DeleteOptions}.
   */
  remove(options?: DeleteOptions): Promise<void> {
    return guardAsync(() => nativeEntryOf(this).remove(options));
  }

  /**
   * Copy this entry and any directory contents. This object's URI is unchanged.
   * An existing destination directory receives a child named after this entry;
   * otherwise `to` is the exact destination.
   * A signal stops the copy soon, at the next 64 KiB chunk or folder entry, also into an Android
   * picked folder. Stopped or failed copies remove output they created before rejecting.
   * With `overwrite`, the copy is written under a temporary name in the destination's folder and
   * swapped in only once complete, so a stopped or failed copy leaves the old file or folder
   * untouched. On Android, a single picked document, or a picked folder whose provider cannot
   * rename or delete, is overwritten in place instead and keeps the bytes written so far.
   * Progress arrives about every 100 ms, plus a final update on success, and never after the
   * promise settles. A folder copy walks the source tree first to get its total.
   * @throws {FileSystemError} `cancelled` after a stopped copy finishes cleanup.
   * @param to A `File` or `Directory` created by this library.
   * @param options Set `overwrite` to replace a same-kind destination; see {@linkcode RelocationOptions}.
   */
  copy(to: FileSystemEntry, options?: RelocationOptions): Promise<void> {
    return withAbortSignal(options?.signal, createRequestOperation, (operation) =>
      withRequestProgress(operation, options?.onProgress, (notify) =>
        relocateEntry("copy", nativeEntryOf(this), nativeEntryOf(to), operation, options, notify),
      ),
    );
  }

  /**
   * Move this entry and update this object's URI on success. Resolves the
   * destination and conflicts as {@linkcode FileSystemEntry.copy} does. A move
   * between storage backends is copy then delete and is not atomic.
   * A move within one volume is one rename: a signal stops it only before it starts, and it
   * reports no progress. Any other move copies first, with the stop, cleanup, overwrite swap and
   * progress of {@linkcode FileSystemEntry.copy}, then removes the source, which cannot be
   * stopped. Its final progress update follows the removal.
   * @throws {FileSystemError} `cancelled` after a stopped move finishes cleanup; the source and
   * this object's URI are unchanged.
   * @param to A `File` or `Directory` created by this library.
   * @param options Set `overwrite` to replace a same-kind destination; see {@linkcode RelocationOptions}.
   */
  move(to: FileSystemEntry, options?: RelocationOptions): Promise<void> {
    return withAbortSignal(options?.signal, createRequestOperation, (operation) =>
      withRequestProgress(operation, options?.onProgress, (notify) =>
        relocateEntry("move", nativeEntryOf(this), nativeEntryOf(to), operation, options, notify),
      ),
    );
  }

  /**
   * Rename within the current parent and update this object's URI. Never overwrites.
   * @param newName A single path component, not a path.
   */
  rename(newName: string): Promise<void> {
    return guardAsync(() => {
      requireNoNul(newName, "An entry name");

      return nativeEntryOf(this).rename(newName);
    });
  }

  /**
   * Set the modification time of an existing entry to `modificationTime` (milliseconds
   * since the epoch), or to now when omitted. Second precision on Android.
   * @throws {FileSystemError} `invalidArgument` for a time that is not finite, before 1970 or
   * past the latest `Date` (8.64e15), `notFound` when nothing is there, `unsupportedScheme`
   * for `content://` and `asset://` entries.
   */
  touch(modificationTime?: number): void {
    guard(() => nativeEntryOf(this).touch(modificationTime));
  }

  /**
   * Observe changes to this entry. A watched file reports `modified`, and
   * `deleted` or `renamed` when it goes away. A watched directory reports
   * `created` and `deleted` for its immediate children, `modified` for a child
   * whose contents changed (Android only), and `modified` for itself when it
   * changed without a child appearing or vanishing. Subdirectories are not
   * watched recursively.
   *
   * When this entry itself is deleted or moved, the listener receives that event
   * and the subscription ends. Hold the returned subscription for as long as events
   * should arrive and call `remove()` when done.
   * @param listener Receives each {@linkcode WatchEvent}.
   * @param options Debounce window and event filter; see {@linkcode WatchOptions}.
   * @throws {FileSystemError} `notFound` when the entry is missing, `permissionDenied` when it
   * cannot be read, `unsupportedScheme` for anything but `file://`.
   */
  watch(listener: (event: WatchEvent) => void, options?: WatchOptions): WatchSubscription {
    const native = guard(() => nativeEntryOf(this).watch(options));

    return WatchSubscription.fromNative(native, listener);
  }
}
