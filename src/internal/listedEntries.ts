import type { HybridObject } from "react-native-nitro-modules";

import type { Directory } from "../specs/Directory.nitro";
import type { DirectoryListing } from "../specs/DirectoryListing.nitro";
import type { File } from "../specs/File.nitro";
import type { FileHandle } from "../specs/FileHandle.nitro";
import type { FileSystemEntry } from "../specs/FileSystemEntry.nitro";
import type { FileSystemWatcher } from "../specs/FileSystemWatcher.nitro";
import type { RequestOperation } from "../specs/RequestOperation.nitro";
import type { ByteProgress } from "../types/ByteProgress";
import type { CreateOptions } from "../types/CreateOptions";
import type { DeleteOptions } from "../types/DeleteOptions";
import type { EntryInfo } from "../types/EntryInfo";
import type { EntryReference } from "../types/EntryReference";
import type { FileOpenMode } from "../types/FileOpenMode";
import type { HashAlgorithm } from "../types/HashAlgorithm";
import type { RelocationRequest } from "../types/RelocationRequest";
import type { WatchOptions } from "../types/WatchOptions";
import type { WriteOptions } from "../types/WriteOptions";

/** A JS view onto one native listing slot. Never pass this facade to a Nitro parameter. */
export class ListedEntry implements FileSystemEntry {
  readonly name = "ListedEntry";
  constructor(
    readonly listing: DirectoryListing,
    readonly index: number,
  ) {}
  toString(): string {
    return "[ListedEntry]";
  }
  equals(other: HybridObject<{ ios: "swift"; android: "kotlin" }>): boolean {
    return other === this;
  }
  dispose(): void {
    this.listing.release(this.index);
  }
  get uri(): string {
    return this.listing.uri(this.index);
  }
  get basename(): string {
    return this.listing.basename(this.index);
  }
  get exists(): boolean {
    return this.listing.exists(this.index);
  }
  get isDirectory(): boolean {
    return this.listing.isDirectory(this.index);
  }
  get modificationTime(): number | undefined {
    return this.listing.modificationTime(this.index);
  }
  get creationTime(): number | undefined {
    return this.listing.creationTime(this.index);
  }
  get parentUri(): string | undefined {
    return this.listing.parentUri(this.index);
  }
  create(options?: CreateOptions): void {
    return this.listing.create(this.index, options);
  }
  info(): EntryInfo {
    return this.listing.info(this.index);
  }
  remove(options?: DeleteOptions): Promise<void> {
    return this.listing.remove(this.index, options);
  }
  copy(
    to: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void> {
    return relocateEntry("copy", this, to, operation, options, onProgress);
  }
  move(
    to: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void> {
    return relocateEntry("move", this, to, operation, options, onProgress);
  }
  rename(newName: string): Promise<void> {
    return this.listing.rename(this.index, newName);
  }
  watch(options?: WatchOptions): FileSystemWatcher {
    return this.listing.watch(this.index, options);
  }
  touch(modificationTime?: number): void {
    return this.listing.touch(this.index, modificationTime);
  }
}

export class ListedFile extends ListedEntry implements File {
  get size(): number | undefined {
    return this.listing.size(this.index);
  }
  get type(): string | undefined {
    return this.listing.type(this.index);
  }
  open(mode?: FileOpenMode): FileHandle {
    return this.listing.open(this.index, mode);
  }
  text(): Promise<string> {
    return this.listing.text(this.index);
  }
  base64(): Promise<string> {
    return this.listing.base64(this.index);
  }
  bytes(): Promise<ArrayBuffer> {
    return this.listing.bytes(this.index);
  }
  writeText(text: string, options?: WriteOptions): Promise<void> {
    return this.listing.writeText(this.index, text, options);
  }
  writeBase64(base64: string, options?: WriteOptions): Promise<void> {
    return this.listing.writeBase64(this.index, base64, options);
  }
  writeBytes(bytes: ArrayBuffer, options?: WriteOptions): Promise<void> {
    return this.listing.writeBytes(this.index, bytes, options);
  }
  hash(
    algorithm: HashAlgorithm,
    operation: RequestOperation,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<string> {
    return this.listing.hash(this.index, algorithm, operation, onProgress);
  }
  contentUri(): string {
    return this.listing.contentUri(this.index);
  }
}

export class ListedDirectory extends ListedEntry implements Directory {
  getSize(operation: RequestOperation): Promise<number> {
    return this.listing.getSize(this.index, operation);
  }
  list(operation: RequestOperation): Promise<DirectoryListing> {
    return this.listing.list(this.index, operation);
  }
  listInfo(operation: RequestOperation): Promise<Array<EntryInfo>> {
    return this.listing.listInfo(this.index, operation);
  }
  createFile(name: string, mimeType?: string): File {
    return this.listing.createFile(this.index, name, mimeType);
  }
  createDirectory(name: string): Directory {
    // SAFETY: native createDirectory returns a concrete directory as the base spec to avoid generated inheritance cycles.
    return this.listing.createDirectory(this.index, name) as Directory;
  }
}

/** Resolve integrations without allocating a native wrapper for an individual child. */
export function entryReference(entry: FileSystemEntry): EntryReference {
  return entry instanceof ListedEntry ? { listing: entry.listing, index: entry.index } : { entry };
}

/**
 * Route a copy or move through the original listing owner without allocating child wrappers.
 * Only `overwrite` crosses to native; the public options also carry the signal and callback.
 */
export function relocateEntry(
  kind: "copy" | "move",
  source: FileSystemEntry,
  to: FileSystemEntry,
  operation: RequestOperation,
  options?: RelocationRequest,
  onProgress?: (progress: ByteProgress) => void,
): Promise<void> {
  const request = options === undefined ? undefined : { overwrite: options.overwrite };

  if (source instanceof ListedEntry) {
    return to instanceof ListedEntry
      ? source.listing[`${kind}Between`](
          source.index,
          to.listing,
          to.index,
          operation,
          request,
          onProgress,
        )
      : source.listing[`${kind}To`](source.index, to, operation, request, onProgress);
  }

  if (to instanceof ListedEntry) {
    return to.listing[`${kind}From`](to.index, source, operation, request, onProgress);
  }

  return source[kind](to, operation, request, onProgress);
}
