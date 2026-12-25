import type { HybridObject } from "react-native-nitro-modules";

import type { ByteProgress } from "../types/ByteProgress";
import type { CaptureDateTags } from "../types/CaptureDateTags";
import type { CaptureLocation } from "../types/CaptureLocation";
import type { CreateOptions } from "../types/CreateOptions";
import type { DeleteOptions } from "../types/DeleteOptions";
import type { EntryInfo } from "../types/EntryInfo";
import type { FileOpenMode } from "../types/FileOpenMode";
import type { HashAlgorithm } from "../types/HashAlgorithm";
import type { RelocationRequest } from "../types/RelocationRequest";
import type { WatchOptions } from "../types/WatchOptions";
import type { WriteOptions } from "../types/WriteOptions";
import type { File } from "./File.nitro";
import type { FileHandle } from "./FileHandle.nitro";
import type { FileSystemEntry } from "./FileSystemEntry.nitro";
import type { FileSystemWatcher } from "./FileSystemWatcher.nitro";
import type { RequestOperation } from "./RequestOperation.nitro";

/** Internal indexed access. Only this owner crosses JSI; children stay native. */
export interface DirectoryListing extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * One immutable tag per child: 0 = file, 1 = directory. Numeric because Nitrogen 0.37.1 cannot
   * emit Android boolean arrays.
   */
  readonly kinds: Array<number>;
  release(index: number): void;
  uri(index: number): string;
  basename(index: number): string;
  exists(index: number): boolean;
  isDirectory(index: number): boolean;
  modificationTime(index: number): number | undefined;
  parentUri(index: number): string | undefined;
  create(index: number, options?: CreateOptions): void;
  info(index: number): EntryInfo;
  remove(index: number, options?: DeleteOptions): Promise<void>;
  rename(index: number, newName: string): Promise<void>;
  watch(index: number, options?: WatchOptions): FileSystemWatcher;
  touch(index: number, modificationTime?: number): void;
  size(index: number): number | undefined;
  type(index: number): string | undefined;
  open(index: number, mode?: FileOpenMode): FileHandle;
  openSequential(index: number): FileHandle;
  text(index: number): Promise<string>;
  base64(index: number): Promise<string>;
  bytes(index: number): Promise<ArrayBuffer>;
  writeText(index: number, text: string, options?: WriteOptions): Promise<void>;
  writeBase64(index: number, base64: string, options?: WriteOptions): Promise<void>;
  writeBytes(index: number, bytes: ArrayBuffer, options?: WriteOptions): Promise<void>;
  hash(
    index: number,
    algorithm: HashAlgorithm,
    operation: RequestOperation,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<string>;
  readCaptureDateTags(index: number): Promise<CaptureDateTags>;
  readCaptureLocation(index: number): Promise<CaptureLocation | undefined>;
  contentUri(index: number): string;
  getSize(index: number, operation: RequestOperation): Promise<number>;
  list(index: number, operation: RequestOperation): Promise<DirectoryListing>;
  listInfo(index: number, operation: RequestOperation): Promise<Array<EntryInfo>>;
  createFile(index: number, name: string, mimeType?: string): File;
  /**
   * Returns the base entry spec to avoid the circular Directory -> DirectoryListing -> Directory
   * C++ headers. The entry represents a directory.
   */
  createDirectory(index: number, name: string): FileSystemEntry;
  copyTo(
    index: number,
    to: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;
  copyFrom(
    index: number,
    source: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;
  copyBetween(
    index: number,
    to: DirectoryListing,
    destination: number,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;
  moveTo(
    index: number,
    to: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;
  moveFrom(
    index: number,
    source: FileSystemEntry,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;
  moveBetween(
    index: number,
    to: DirectoryListing,
    destination: number,
    operation: RequestOperation,
    options?: RelocationRequest,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<void>;
}
