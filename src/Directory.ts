import { File } from "./File";
import { FileSystemEntry } from "./FileSystemEntry";
import { guard } from "./internal/guard";
import { ListedDirectory, ListedFile } from "./internal/listedEntries";
import { attachNativeEntry, nativeEntryOf } from "./internal/nativeEntries";
import { createRequestOperation, withAbortSignal } from "./internal/requestOperation";
import { requireNoNul } from "./internal/requireNoNul";
import type { Directory as DirectorySpec } from "./specs/Directory.nitro";
import type { CancelOptions } from "./types/CancelOptions";
import type { DirectoryCreateOptions } from "./types/DirectoryCreateOptions";
import type { EntryInfo } from "./types/EntryInfo";

/**
 * A directory location with child creation and enumeration, created by
 * `FileSystem.directory`, {@linkcode Directory.createDirectory}, or a listing.
 * Failures are `FileSystemError`s.
 */
export class Directory extends FileSystemEntry {
  /** @internal */
  static fromNative(native: DirectorySpec): Directory {
    return new Directory(native);
  }

  private constructor(native: DirectorySpec) {
    super();
    attachNativeEntry(this, native);
  }

  /** Always `true`. Narrows a `File | Directory` union. */
  get isDirectory(): true {
    return true;
  }

  /**
   * Create an empty directory synchronously. An existing directory fails with `alreadyExists`
   * unless `idempotent` keeps it and its contents; a file at the location always fails.
   * @param options Missing parents and an existing directory; see
   * {@linkcode DirectoryCreateOptions}.
   * @throws {FileSystemError} `notFound` when a parent is missing, `alreadyExists` on conflict,
   * `notADirectory` for a file at the location, `permissionDenied` for read-only locations.
   */
  create(options?: DirectoryCreateOptions): void {
    guard(() => nativeEntryOf(this).create(options));
  }

  /**
   * Sum the file-content bytes of this directory's whole tree; zero for an empty tree. Directory
   * metadata and entries {@linkcode Directory.list} skips, such as symlinks, are excluded, and
   * every file entry counts even when entries share data. Not allocated disk space. Providers
   * without file lengths are read to count bytes. Not an atomic snapshot: await your mutations
   * first; external changes can affect the total. No partial total is returned after a failure.
   * @param options See {@linkcode CancelOptions}. Cancellation stops at the next entry, or the next
   * chunk of a file whose size has to be counted.
   * @returns Total bytes, as a safe integer.
   * @throws {FileSystemError} `cancelled` when aborted before the total is complete,
   * `notFound` for a missing entry, `notADirectory` if this location holds a file,
   * `permissionDenied` for denied access, or `ioError` when the total cannot be
   * represented as a safe integer.
   * @see {@linkcode Directory.list}
   */
  getSize(options?: CancelOptions): Promise<number> {
    return withAbortSignal(options?.signal, createRequestOperation, (operation) =>
      nativeOf(this).getSize(operation),
    );
  }

  /**
   * List the immediate children as {@linkcode File} and {@linkcode Directory} objects, without
   * recursion or guaranteed order; narrow with `isDirectory` or `instanceof`. One live child
   * keeps its whole listing's native storage and access alive; metadata is still read live.
   * @param options See {@linkcode CancelOptions}. Cancellation stops at the next entry.
   * @throws {FileSystemError} `cancelled` when aborted before the listing is complete,
   * `notFound` when the directory is missing, `notADirectory` when a file is at this URI.
   */
  async list(options?: CancelOptions): Promise<Array<File | Directory>> {
    const entries = await withAbortSignal(options?.signal, createRequestOperation, (operation) =>
      nativeOf(this).list(operation),
    );

    return entries.kinds.map((kind, index) =>
      kind === 1
        ? Directory.fromNative(new ListedDirectory(entries, index))
        : File.fromNative(new ListedFile(entries, index)),
    );
  }

  /**
   * Snapshot the metadata of the immediate children in one native call, with the entries and
   * unspecified order of {@linkcode Directory.list}. Every row reports `exists: true`; directory
   * size and MIME type are absent, and unknown file metadata stays absent rather than zero or a
   * generic type. Compressed Android assets may be read to size them. Not live and not atomic:
   * await your mutations first. Keep a picked or restored directory alive while using its
   * children's URIs.
   * @param options See {@linkcode CancelOptions}. Cancellation stops at the next entry.
   * @throws {FileSystemError} `cancelled` when aborted before the snapshot is complete,
   * `notFound` for a missing directory, `notADirectory` for a file at this location,
   * or `permissionDenied` for denied access.
   * @see {@linkcode FileSystemEntry.info}
   */
  listInfo(options?: CancelOptions): Promise<Array<EntryInfo>> {
    return withAbortSignal(options?.signal, createRequestOperation, (operation) =>
      nativeOf(this).listInfo(operation),
    );
  }

  /**
   * Create an empty child file synchronously and return it.
   * @param name A single path component. An existing child throws `alreadyExists`.
   * @param mimeType A hint for storage backends that record a type; ignored for `file://`.
   */
  createFile(name: string, mimeType?: string): File {
    requireNoNul(name, "An entry name");

    return File.fromNative(guard(() => nativeOf(this).createFile(name, mimeType)));
  }

  /**
   * Create an empty child directory synchronously and return it.
   * @param name A single path component. An existing child throws `alreadyExists`.
   */
  createDirectory(name: string): Directory {
    requireNoNul(name, "An entry name");

    return Directory.fromNative(guard(() => nativeOf(this).createDirectory(name)));
  }
}

function nativeOf(directory: Directory): DirectorySpec {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Directory is only ever built from a DirectorySpec
  return nativeEntryOf(directory) as DirectorySpec;
}
