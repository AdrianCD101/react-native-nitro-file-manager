import { FileHandle } from "./FileHandle";
import { FileSystemEntry } from "./FileSystemEntry";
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
import type { FileCreateOptions } from "./types/FileCreateOptions";
import type { FileOpenMode } from "./types/FileOpenMode";
import type { HashAlgorithm } from "./types/HashAlgorithm";
import type { HashOptions } from "./types/HashOptions";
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
   * MIME type from the extension or storage provider, or `undefined` when unknown.
   * A picker-imported copy retains its source MIME snapshot until moved or renamed.
   * Reconstructing a local entry by URI, listing, or restore uses local inference.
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
   * @throws {FileSystemError} `notFound` when the file is missing, `permissionDenied` when the mode is not allowed.
   */
  open(mode?: FileOpenMode): FileHandle {
    return FileHandle.fromNative(guard(() => nativeOf(this).open(mode)));
  }

  /** Read the entire file as strict UTF-8 text. Rejects with `ioError` when the bytes are not valid UTF-8. */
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
   * Write raw bytes, replacing existing contents unless `append` is set.
   * A view over a whole `ArrayBuffer` is written without a copy. Any other view, such as
   * `bytes.subarray(10, 20)`, is copied first, so only the bytes inside it are written.
   * Anything else rejects with `invalidArgument` before the file is touched.
   * Keep the bytes unchanged until the promise settles.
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
   * A URI another app can open, for share sheets and Intents. On Android a `file://`
   * file in the app's files, cache, external files or external cache directory is
   * served as `content://` by this library's FileProvider; grant the receiving Intent
   * `FLAG_GRANT_READ_URI_PERMISSION`. A `content://` file is returned unchanged.
   * On iOS the file URI itself, which `UIActivityViewController` accepts.
   * @throws {FileSystemError} `unsupportedScheme` for an `asset://` file. On Android,
   * `invalidArgument` for a `file://` file anywhere else, `noBackupDirectory` and
   * secondary volumes included; `Sharing.share()` still hands such a file over,
   * because it copies first.
   */
  contentUri(): string {
    return guard(() => nativeOf(this).contentUri());
  }

  /**
   * Open a WHATWG `ReadableStream` over the file's bytes. The file is opened for
   * reading immediately, so a missing file throws here rather than erroring the
   * stream. A default reader receives `Uint8Array` chunks of up to 64 KiB; a BYOB
   * reader fills its own buffers. The underlying handle closes at end of file,
   * on `cancel`, and when a read fails, and a failed read errors the stream with
   * a `FileSystemError`. On Android it also reads a `content://` document the provider
   * streams through a pipe, which {@linkcode File.open} rejects because it cannot seek.
   *
   * React Native has no built-in streams: install a polyfill such as
   * `web-streams-polyfill` before calling this.
   * @throws {FileSystemError} `notFound` when the file is missing, `unknown` when no `ReadableStream` global exists.
   */
  readableStream(): ReadableStream<Uint8Array> {
    ensureReadableStream();

    return createFileReadableStream(
      FileHandle.fromNative(guard(() => nativeOf(this).openSequential())),
    );
  }

  /**
   * Open a WHATWG `WritableStream` that writes each chunk to the file in order.
   * Chunks are `ArrayBuffer`s or views such as `Uint8Array`. Like
   * {@linkcode File.writeBytes}, starting the stream creates a missing file when
   * its parent exists and truncates existing contents unless `append` is set;
   * this happens before the first chunk is written. A failure at any step errors
   * the stream, so the writer's `write`, `close`, and `closed` promises reject
   * with a `FileSystemError`. `close` and `abort` release the file.
   *
   * React Native has no built-in streams: install a polyfill such as
   * `web-streams-polyfill` before calling this.
   * @param options Set `append` to keep existing contents; see {@linkcode WriteOptions}.
   * @throws {FileSystemError} `unknown` when no `WritableStream` global exists.
   */
  writableStream(options?: WriteOptions): WritableStream<ArrayBuffer | ArrayBufferView> {
    ensureWritableStream();

    return createFileWritableStream(this, options);
  }
}
