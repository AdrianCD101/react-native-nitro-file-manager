import type { HybridObject } from "react-native-nitro-modules";

import type { FileOpenMode } from "../types/FileOpenMode";

/**
 * An open native file resource returned by `File.open`.
 * Byte operations are synchronous: use bounded chunks to avoid blocking JavaScript.
 * Always call {@linkcode FileHandle.close}; garbage collection is only a safety net.
 */
export interface FileHandle extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Whether this handle is still open; remains readable after close. */
  readonly isOpen: boolean;

  /** Access mode chosen at open time; remains readable after close. */
  readonly mode: FileOpenMode;

  /** Return the current byte offset synchronously. Throws if closed. */
  getOffset(): number;

  /**
   * Seek synchronously to a finite, nonnegative safe integer byte offset. Throws if closed or the
   * offset is invalid.
   */
  seek(offset: number): void;

  /** Return the current file length in bytes synchronously. Throws if closed. */
  getSize(): number;

  /**
   * Read up to `length` bytes and advance the offset by the bytes read.
   * Length must be a nonnegative integer. Returns an empty buffer at end of file.
   * Throws if closed or not opened for reading.
   */
  readBytes(length: number): ArrayBuffer;

  /**
   * Write bytes at the current offset and advance it by the bytes written. Throws if closed or
   * not opened for writing.
   */
  writeBytes(bytes: ArrayBuffer): void;

  /**
   * Set the file length to `size` bytes synchronously. Bytes past `size` are dropped; growing
   * adds zeros. The offset stays unless it is past `size`, when it moves to `size`.
   * Size must be a finite, nonnegative safe integer. Throws if closed or not opened for writing.
   */
  truncate(size: number): void;

  /**
   * Release the native file resource synchronously. Repeated calls are safe; subsequent byte
   * operations throw.
   */
  close(): void;
}
