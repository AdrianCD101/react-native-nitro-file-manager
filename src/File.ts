import { FileHandle } from "./FileHandle";
import { FileSystemEntry } from "./FileSystemEntry";
import { captureDateOf } from "./internal/captureDate";
import { captureLocationOf } from "./internal/captureLocation";
import { guard, guardAsync } from "./internal/guard";
import { attachNativeEntry, nativeEntryOf } from "./internal/nativeEntries";
import { attachNativeFile, nativeFileOf as nativeOf } from "./internal/nativeFiles";
import {
  createRequestOperation,
  withAbortSignal,
  withRequestProgress,
} from "./internal/requestOperation";
import { toArrayBuffer } from "./internal/toArrayBuffer";
import type { File as FileSpec } from "./specs/File.nitro";
import { ensureReadableStream, ensureWritableStream } from "./streams/ensureStreams";
import { createFileReadableStream } from "./streams/readableStream";
import { createFileWritableStream } from "./streams/writableStream";
import type { CaptureDate } from "./types/CaptureDate";
import type { CaptureLocation } from "./types/CaptureLocation";
import type { FileCreateOptions } from "./types/FileCreateOptions";
import type { FileOpenMode } from "./types/FileOpenMode";
import type { HashAlgorithm } from "./types/HashAlgorithm";
import type { HashOptions } from "./types/HashOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { PickMediaAndroidOptions } from "./types/PickMediaAndroidOptions";
import type { WriteOptions } from "./types/WriteOptions";

/**
 * A file location with content access, created by `FileSystem.file`,
 * `Directory.createFile`, or a listing. Whole-file reads allocate results
 * proportional to the file size; use {@linkcode File.open} for incremental access.
 * Failures are `FileSystemError`s.
 */
export class File extends FileSystemEntry {
  /** @internal */
  static fromNative(native: FileSpec): File {
    return new File(native);
  }

  private constructor(native: FileSpec) {
    super();
    attachNativeEntry(this, native);
    attachNativeFile(this, native);
  }

  /** Always `false`. Narrows a `File | Directory` union. */
  get isDirectory(): false {
    return false;
  }

  /**
   * Create an empty file synchronously. An existing file fails with `alreadyExists` unless
   * `overwrite` truncates it; a directory at the location always fails.
   * @param options Missing parents and an existing file; see {@linkcode FileCreateOptions}.
   * @throws {FileSystemError} `notFound` when a parent is missing, `alreadyExists` on conflict,
   * `isADirectory` for a directory at the location, `permissionDenied` for read-only locations.
   */
  create(options?: FileCreateOptions): void {
    guard(() => nativeEntryOf(this).create(options));
  }

  /** Length in bytes, or `undefined` when the file is missing or its size is unavailable. */
  get size(): number | undefined {
    return nativeOf(this).size;
  }

  /**
   * MIME type from the extension or storage provider, or `undefined` when unknown. A
   * picker-imported copy keeps its source's type until moved or renamed; an entry rebuilt by URI,
   * listing or restore infers it locally.
   */
  get type(): string | undefined {
    return nativeOf(this).type;
  }

  /**
   * Open the existing file synchronously for incremental byte access.
   * `truncate` clears existing contents and permits writes starting at byte zero.
   * The caller must close the returned {@linkcode FileHandle}, preferably in a `finally` block.
   * @param mode Access mode; see {@linkcode FileOpenMode}.
   * @default 'read'
   * @throws {FileSystemError} `notFound` when the file is missing, `permissionDenied` when the mode
   * is not allowed.
   */
  open(mode?: FileOpenMode): FileHandle {
    return FileHandle.fromNative(guard(() => nativeOf(this).open(mode)));
  }

  /** Read the entire file as strict UTF-8 text. Rejects `ioError` for invalid UTF-8. */
  text(): Promise<string> {
    return guardAsync(() => nativeOf(this).text());
  }

  /** Read the entire file and encode it as standard base64. */
  base64(): Promise<string> {
    return guardAsync(() => nativeOf(this).base64());
  }

  /** Read the entire file as raw bytes. */
  bytes(): Promise<ArrayBuffer> {
    return guardAsync(() => nativeOf(this).bytes());
  }

  /**
   * Write UTF-8 text, replacing existing contents unless `append` is set.
   * Creates a missing file when its parent exists; never creates parent directories.
   * @param options See {@linkcode WriteOptions}.
   */
  writeText(text: string, options?: WriteOptions): Promise<void> {
    return guardAsync(() => nativeOf(this).writeText(text, options));
  }

  /**
   * Decode base64 and write the bytes, replacing existing contents unless `append` is set.
   * Malformed base64 rejects with `invalidArgument` before the file is touched.
   * @param options See {@linkcode WriteOptions}.
   */
  writeBase64(base64: string, options?: WriteOptions): Promise<void> {
    return guardAsync(() => nativeOf(this).writeBase64(base64, options));
  }

  /**
   * Write raw bytes, replacing existing contents unless `append` is set. A view over a whole
   * `ArrayBuffer` is written without a copy; any other view is copied, so only its own bytes are
   * written. Anything else rejects `invalidArgument` before the file is touched. Keep the bytes
   * unchanged until the promise settles.
   * @param bytes An `ArrayBuffer`, or a view such as `Uint8Array` or `DataView`.
   * @param options See {@linkcode WriteOptions}.
   */
  writeBytes(bytes: ArrayBuffer | ArrayBufferView, options?: WriteOptions): Promise<void> {
    return guardAsync(() => nativeOf(this).writeBytes(toArrayBuffer(bytes), options));
  }

  /**
   * Compute a digest over the file's contents as a lowercase hexadecimal string.
   * @param algorithm See {@linkcode HashAlgorithm}.
   * @param options See {@linkcode HashOptions}. Cancellation stops soon, at the next step.
   * Progress arrives about every 100 ms, plus a final update on success, and never after the
   * promise settles.
   * @throws {FileSystemError} `cancelled` when aborted before completion; storage errors otherwise.
   */
  hash(algorithm: HashAlgorithm, options?: HashOptions): Promise<string> {
    return withAbortSignal(options?.signal, createRequestOperation, (operation) =>
      withRequestProgress(operation, options?.onProgress, (notify) =>
        nativeOf(this).hash(algorithm, operation, notify),
      ),
    );
  }

  /**
   * Read when the photo was taken from the file's EXIF `DateTimeOriginal`, with its
   * `OffsetTimeOriginal` UTC offset when the file records one. Reads JPEG, HEIC and PNG images;
   * on Android, HEIC needs API 28 or later. It reads only the file's own bytes, so it needs
   * no permission and works the same on a picked import as on any other file.
   * @returns `undefined` when the file records no valid capture date: an image without EXIF, a
   * video, or any other file.
   * @throws {FileSystemError} `notFound` when the file is missing; storage errors otherwise.
   */
  captureDate(): Promise<CaptureDate | undefined> {
    return guardAsync(async () => captureDateOf(await nativeOf(this).readCaptureDateTags()));
  }

  /**
   * Read where the photo was taken from the file's EXIF GPS coordinates. Reads JPEG, HEIC and PNG
   * images; on Android, HEIC needs API 28 or later. It reads only the file's own bytes, so it needs
   * no permission and never asks where the device is now.
   *
   * A photo picked on Android has no location unless the pick sets
   * {@linkcode PickMediaAndroidOptions.requestLocation}, the device supports it and the person
   * agrees. On iOS the picked copy keeps it, unless the person turns it off in the picker's options.
   * @returns `undefined` when the file records no usable location: an image without both
   * coordinates, coordinates out of range or exactly `0, 0`, which cameras write without a GPS fix,
   * a video, or any other file.
   * @throws {FileSystemError} `notFound` when the file is missing; storage errors otherwise.
   */
  captureLocation(): Promise<CaptureLocation | undefined> {
    return guardAsync(async () => captureLocationOf(await nativeOf(this).readCaptureLocation()));
  }

  /**
   * A URI another app can open, for share sheets and Intents. On Android a `file://` file in the
   * app's files, cache, external files or external cache directory is served as `content://` by
   * this library's FileProvider (grant `FLAG_GRANT_READ_URI_PERMISSION`), and a `content://` file
   * is returned unchanged. On iOS, the file URI itself.
   * @throws {FileSystemError} `unsupportedScheme` for an `asset://` file. On Android,
   * `invalidArgument` for a `file://` file anywhere else, `noBackupDirectory` and secondary
   * volumes included; `Sharing.share()` still hands such a file over, as it copies first.
   */
  contentUri(): string {
    return guard(() => nativeOf(this).contentUri());
  }

  /**
   * Open a WHATWG `ReadableStream` over the file's bytes. The file opens now, so a missing file
   * throws here rather than erroring the stream. A default reader gets `Uint8Array` chunks of up
   * to 64 KiB; a BYOB reader fills its own buffers. The handle closes at end of file, on
   * `cancel`, and on a failed read, which errors the stream with a `FileSystemError`. On Android
   * it also reads a piped `content://` document, which {@linkcode File.open} rejects as unseekable.
   * React Native has no built-in streams: install a polyfill such as `web-streams-polyfill` first.
   * @throws {FileSystemError} `notFound` when the file is missing, `unknown` when no
   * `ReadableStream` global exists.
   */
  readableStream(): ReadableStream<Uint8Array> {
    ensureReadableStream();

    return createFileReadableStream(
      FileHandle.fromNative(guard(() => nativeOf(this).openSequential())),
    );
  }

  /**
   * Open a WHATWG `WritableStream` that writes each chunk, an `ArrayBuffer` or a view, to the
   * file in order. Before the first chunk, starting it creates a missing file when its parent
   * exists and truncates unless `append` is set, as {@linkcode File.writeBytes} does. A failure
   * errors the stream, so `write`, `close` and `closed` reject with a `FileSystemError`. `close`
   * and `abort` release the file.
   * React Native has no built-in streams: install a polyfill such as `web-streams-polyfill` first.
   * @param options Set `append` to keep existing contents; see {@linkcode WriteOptions}.
   * @throws {FileSystemError} `unknown` when no `WritableStream` global exists.
   */
  writableStream(options?: WriteOptions): WritableStream<ArrayBuffer | ArrayBufferView> {
    ensureWritableStream();

    return createFileWritableStream(this, options);
  }
}
