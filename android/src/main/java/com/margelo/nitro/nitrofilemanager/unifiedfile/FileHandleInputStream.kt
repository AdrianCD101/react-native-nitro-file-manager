package com.margelo.nitro.nitrofilemanager.unifiedfile

import java.io.InputStream

/** Reads a handle front to back for stream-only readers. Closing closes the handle once. */
internal class FileHandleInputStream(private val handle: FileHandleBackend) : InputStream() {
  private var closed = false

  override fun read(): Int {
    val one = ByteArray(1)
    return if (read(one, 0, 1) == -1) -1 else one[0].toInt() and 0xFF
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    val chunk = handle.read(length.toLong()).getBuffer(false)
    if (!chunk.hasRemaining()) return -1
    val count = chunk.remaining()
    chunk.get(buffer, offset, count)
    return count
  }

  override fun close() {
    if (closed) return
    closed = true
    handle.close()
  }
}
