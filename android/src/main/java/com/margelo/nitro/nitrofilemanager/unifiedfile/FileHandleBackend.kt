package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.core.ArrayBuffer

/** Runs synchronously on the JS thread; offsets and lengths are already validated. */
interface FileHandleBackend {
  fun offset(): Long

  /** Positions past EOF are allowed, as in POSIX. */
  fun seek(offset: Long)

  fun size(): Long

  /** Returns a new owning buffer, shorter near EOF and empty at or past it. */
  fun read(length: Long): ArrayBuffer

  /** [contents] is borrowed from JS for this call only. */
  fun write(contents: ArrayBuffer)

  /** Growth reads as zeros. A position past [size] moves to [size]. */
  fun truncate(size: Long)

  /** Called at most once. */
  fun close()
}
