import type { ByteProgress } from "../types/ByteProgress";
import type { CaptureDateTags } from "../types/CaptureDateTags";
import type { CaptureLocation } from "../types/CaptureLocation";
import type { FileOpenMode } from "../types/FileOpenMode";
import type { HashAlgorithm } from "../types/HashAlgorithm";
import type { WriteOptions } from "../types/WriteOptions";
import type { FileHandle } from "./FileHandle.nitro";
import type { FileSystemEntry } from "./FileSystemEntry.nitro";
import type { RequestOperation } from "./RequestOperation.nitro";

/**
 * A file entry extending {@linkcode FileSystemEntry} with content access.
 * Whole-file reads allocate results proportional to file size; use
 * {@linkcode File.open} for incremental byte access.
 */
export interface File extends FileSystemEntry {
  /** File length in bytes, or undefined when the file is missing or its size is unavailable. */
  readonly size: number | undefined;

  /** MIME type, or undefined when it cannot be determined. */
  readonly type: string | undefined;

  /**
   * Open an existing file synchronously for incremental byte access; defaults to `read`.
   * Never creates a missing file; unsupported access throws. The caller must close the returned
   * {@linkcode FileHandle}, preferably in a `finally` block.
   */
  open(mode?: FileOpenMode): FileHandle;

  /**
   * Internal, for `readableStream()`: open the existing file for reading front to back.
   * Unlike `open('read')`, it accepts a provider stream that cannot seek, such as a pipe;
   * on that handle `seek` and `getSize` throw `ioError`. The caller must close the handle.
   */
  openSequential(): FileHandle;

  /** Read the entire file as strict UTF-8 text. Rejects with `ioError` if decoding fails. */
  text(): Promise<string>;

  /** Read the entire file and encode its bytes as base64. */
  base64(): Promise<string>;

  /** Read the entire file as raw bytes. */
  bytes(): Promise<ArrayBuffer>;

  /**
   * Write UTF-8 text, replacing existing contents unless `append` is true.
   * Creates a missing file if its parent exists; never creates parent directories.
   */
  writeText(text: string, options?: WriteOptions): Promise<void>;

  /**
   * Decode base64 and write the bytes, replacing existing contents unless `append` is true.
   * Creates a missing file if its parent exists; never creates parent directories.
   */
  writeBase64(base64: string, options?: WriteOptions): Promise<void>;

  /**
   * Write raw bytes, replacing existing contents unless `append` is true. Keep the buffer
   * unchanged until completion. Creates a missing file if its parent exists; never creates
   * parent directories.
   */
  writeBytes(bytes: ArrayBuffer, options?: WriteOptions): Promise<void>;

  /**
   * Compute a digest over the file's contents and return a lowercase hexadecimal string.
   * `onProgress` gets throttled updates and a final one after the commit; without it,
   * native skips the size probe.
   */
  hash(
    algorithm: HashAlgorithm,
    operation: RequestOperation,
    onProgress?: (progress: ByteProgress) => void,
  ): Promise<string>;

  /**
   * Read the raw EXIF `DateTimeOriginal` and `OffsetTimeOriginal` strings. A field is undefined
   * when the file records none, as for any file that is not an image the platform reads.
   */
  readCaptureDateTags(): Promise<CaptureDateTags>;

  /**
   * Read the EXIF GPS coordinates, signed by their hemispheres but not range-checked. Undefined
   * unless the file records both coordinates. Without a hemisphere, Android finds no location and
   * iOS assumes north or east (ADR-0046).
   */
  readCaptureLocation(): Promise<CaptureLocation | undefined>;

  /**
   * A URI another app can open. On Android a `file://` file in the app's files, cache,
   * external files or external cache directory becomes a `content://` URI served by this
   * library's FileProvider (grant the receiving Intent read permission); any other
   * `file://` file throws `invalidArgument` (ADR-0039); a `content://` file is returned as
   * is; `asset://` throws `unsupportedScheme`. On iOS, the file URI itself.
   */
  contentUri(): string;
}
