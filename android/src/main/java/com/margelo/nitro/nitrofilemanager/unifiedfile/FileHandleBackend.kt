package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.core.ArrayBuffer

/**
 * The open resource behind a `FileHandle`, returned by [UnifiedFile.openHandle].
 * Every member runs synchronously on the JS thread and is bounded by the caller's
 * arguments and the current length. Offsets and lengths are already validated.
 */
interface FileHandleBackend {
  /** The current position in bytes from the start. */
  fun offset(): Long

  /** Move the position to [offset]. Positions past EOF are allowed, as in POSIX. */
  fun seek(offset: Long)

  /** The current length in bytes. */
  fun size(): Long

  /**
   * Read up to [length] bytes from the current position into a new owning
   * `ArrayBuffer`, bounded by the bytes left before EOF. Returns a shorter
   * buffer at EOF and an empty one at or past it.
   */
  fun read(length: Long): ArrayBuffer

  /** Write every byte of [contents] at the current position. The buffer is borrowed from JS for this call only. */
  fun write(contents: ArrayBuffer)

  /**
   * Set the length to [size]: bytes past it are dropped and growth reads as zeros.
   * A position past [size] moves to [size]; any other position stays.
   */
  fun truncate(size: Long)

  /** Release the resource. Called at most once. */
  fun close()
}
