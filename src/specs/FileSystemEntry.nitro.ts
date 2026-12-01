import type { HybridObject } from "react-native-nitro-modules";

import type { ByteProgress } from "../types/ByteProgress";
import type { CreateOptions } from "../types/CreateOptions";
import type { DeleteOptions } from "../types/DeleteOptions";
import type { EntryInfo } from "../types/EntryInfo";
import type { RelocationRequest } from "../types/RelocationRequest";
import type { WatchOptions } from "../types/WatchOptions";
import type { FileSystemWatcher } from "./FileSystemWatcher.nitro";
import type { RequestOperation } from "./RequestOperation.nitro";

/**
 * Common contract for file and directory entries, including children accessed
 * through the `DirectoryListing` returned by `Directory.list`.
 * An entry object can refer to a location that does not yet exist.
 * Metadata access and creation are synchronous; operations that scale with
 * contents return promises. Failures throw or reject native errors.
 */
export interface FileSystemEntry extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Current URI, updated after a successful move or rename. File/asset directories end in `/`; SAF keeps its document URI. */
  readonly uri: string;

  /** File or directory name without a trailing `/`; provider-backed entries use their display name. */
  readonly basename: string;

  /** Whether an entry currently exists at this URI. */
  readonly exists: boolean;

  /** Whether this object represents a directory, even before it is created. */
  readonly isDirectory: boolean;

  /** Last modification time in milliseconds since the Unix epoch, or undefined when missing or unavailable. */
  readonly modificationTime: number | undefined;

  /** Creation time in milliseconds since the Unix epoch, or undefined when missing or unavailable. */
  readonly creationTime: number | undefined;

  /** Containing directory URI, or undefined at a root or when the backend cannot expose a parent. File/asset directories end in `/`; SAF keeps its document URI. */
  readonly parentUri: string | undefined;

  /** Create an empty file or directory synchronously, using {@linkcode CreateOptions} for parents and conflicts. */
  create(options?: CreateOptions): void;

  /** Read a metadata snapshot synchronously without traversing directory contents. Missing entries report `exists: false`. */
  info(): EntryInfo;

  /** Delete this entry, recursively removing directory contents. Missing entries reject unless `idempotent` is true. */
  remove(options?: DeleteOptions): Promise<void>;

  /**
   * Copy this entry and any directory contents without changing this object's URI.
   * An existing destination directory receives a child with this entry's name;
   * otherwise `to` identifies the exact destination. Conflicts reject unless overwrite is enabled.
   * `onProgress` gets throttled updates and a final one after the commit; without it, native
   * skips a folder copy's size walk.
   */
  copy(
    to: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;

  /**
   * Move this entry, updating this object's URI on success.
   * Resolves the destination and handles conflicts as {@linkcode FileSystemEntry.copy} does.
   * A rename commits as it starts and reports no progress. A move that has to copy commits once
   * its copy is complete, then removes the source and sends its final update.
   */
  move(
    to: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;

  /** Rename within the current parent and update this object's URI. Accepts a single name, not a path; conflicts reject. */
  rename(newName: string): Promise<void>;

  /**
   * Start observing this entry and return the active {@linkcode FileSystemWatcher}.
   * Only `file://` entries can be watched. Throws `notFound` when the entry is missing,
   * `permissionDenied` when it cannot be read, and `unsupportedScheme` for other schemes.
   * @param options Debounce window and event filter; see {@linkcode WatchOptions}.
   */
  watch(options?: WatchOptions): FileSystemWatcher;

  /**
   * Set the modification time of an existing entry to `modificationTime`, milliseconds
   * since the epoch, or to now when omitted. Throws `notFound` when nothing is there and
   * `unsupportedScheme` for entries that are not `file://`.
   */
  touch(modificationTime?: number): void;
}
