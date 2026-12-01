import { guard } from "./internal/guard";
import { readSlot } from "./internal/readSlot";
import { toArrayBuffer } from "./internal/toArrayBuffer";
import type { FileHandle as FileHandleSpec } from "./specs/FileHandle.nitro";
import type { FileOpenMode } from "./types/FileOpenMode";

/**
 * An open file resource returned by `File.open`. Byte operations are synchronous
 * and bounded by their arguments, so read in chunks to keep JavaScript responsive.
 * Always call {@linkcode FileHandle.close}; garbage collection is only a safety net.
 * Failures are `FileSystemError`s.
 */
export class FileHandle {
  /** @internal */
  static fromNative(native: FileHandleSpec): FileHandle {
    return new FileHandle(native);
  }

  private constructor(native: FileHandleSpec) {
    Object.defineProperty(this, NATIVE_FILE_HANDLE, { value: native });
  }

  /** Whether this handle is still open. Stays readable after {@linkcode FileHandle.close}. */
  get isOpen(): boolean {
    return nativeOf(this).isOpen;
  }

  /** The access mode chosen at open time. Stays readable after close. */
  get mode(): FileOpenMode {
    return nativeOf(this).mode;
  }

  /**
   * The current byte offset.
   * @throws {FileSystemError} `handleClosed`.
   */
  getOffset(): number {
    return guard(() => nativeOf(this).getOffset());
  }

  /**
   * Move to a byte offset. Offsets past the end are allowed; a later write extends the file.
   * @param offset A finite, nonnegative safe integer.
   * @throws {FileSystemError} `invalidArgument` for other offsets, `handleClosed`.
   */
  seek(offset: number): void {
    guard(() => nativeOf(this).seek(offset));
  }

  /**
   * The current file length in bytes.
   * @throws {FileSystemError} `handleClosed`.
   */
  getSize(): number {
    return guard(() => nativeOf(this).getSize());
  }

  /**
   * Read up to `length` bytes from the offset and advance it by the bytes read.
   * Returns a shorter buffer near the end of the file and an empty one at or past it.
   * @param length A nonnegative safe integer.
   * @throws {FileSystemError} `permissionDenied` when not opened for reading, `handleClosed`.
   */
  readBytes(length: number): ArrayBuffer {
    return guard(() => nativeOf(this).readBytes(length));
  }

  /**
   * Write every byte at the offset and advance it. In `append` mode every write goes to the end.
   * A view over a whole `ArrayBuffer` is written without a copy; any other view is copied
   * first, so only the bytes inside it are written.
   * @param bytes An `ArrayBuffer`, or a view such as `Uint8Array` or `DataView`.
   * @throws {FileSystemError} `invalidArgument` for any other value, `permissionDenied` when not opened for writing, `handleClosed`.
   */
  writeBytes(bytes: ArrayBuffer | ArrayBufferView): void {
    guard(() => nativeOf(this).writeBytes(toArrayBuffer(bytes)));
  }

  /**
   * Set the file length to `size` bytes. A smaller size drops the bytes past it; a larger one
   * adds zeros. The offset stays where it is unless it is past `size`, in which case it moves to
   * `size`. In `append` mode the next write still lands at the new end. Unlike the `truncate`
   * open mode, which empties the file when it opens, this works at any time on an open handle.
   * @param size A finite, nonnegative safe integer.
   * @throws {FileSystemError} `invalidArgument` for other sizes, `permissionDenied` when not
   * opened for writing, `permissionDenied` or `ioError` when the storage refuses, `handleClosed`.
   */
  truncate(size: number): void {
    guard(() => nativeOf(this).truncate(size));
  }

  /** Release the file resource. Repeated calls are safe; later byte operations throw `handleClosed`. */
  close(): void {
    guard(() => nativeOf(this).close());
  }
}

/** Kept off the class so the public type has no private members and the Jest mock can be a plain object. */
const NATIVE_FILE_HANDLE = Symbol("nativeFileHandle");

type Attached = { readonly [NATIVE_FILE_HANDLE]?: FileHandleSpec };

function nativeOf(handle: FileHandle): FileHandleSpec {
  // SAFETY: only the constructor defines the symbol, always with a FileHandleSpec; foreign objects and copies read undefined.
  const native = readSlot(handle as Attached, NATIVE_FILE_HANDLE);

  if (native === undefined) {
    throw new TypeError("Expected a FileHandle returned by File.open");
  }

  return native;
}
