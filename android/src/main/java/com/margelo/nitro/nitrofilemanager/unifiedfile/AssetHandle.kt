package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.IOException
import java.io.InputStream
import java.nio.channels.Channels

/**
 * A read-only `FileHandle` over an `AssetManager` stream. Assets live inside the
 * APK, so a raw descriptor would expose the whole archive; instead the position
 * is tracked here and backward seeks use the stream's mark and reset, which
 * `AssetInputStream` implements natively. `available()` on a fresh asset stream
 * is its full length.
 */
internal class AssetHandle(private val stream: InputStream) : FileHandleBackend {
  private val channel = Channels.newChannel(stream)
  private val length: Long = io("Read asset size") { stream.available().toLong() }

  /** Logical position; may sit past EOF after a seek, in which case reads are empty. */
  private var position: Long = 0

  init {
    stream.mark(Int.MAX_VALUE)
  }

  override fun offset(): Long = position

  override fun size(): Long = length

  override fun seek(offset: Long) {
    if (offset < position) {
      io("Seek asset") { stream.reset() }
      position = 0
    }
    val reachable = minOf(offset, length)
    while (position < reachable) {
      val skipped = io("Seek asset") { stream.skip(reachable - position) }
      if (skipped <= 0) break
      position += skipped
    }
    position = offset
  }

  override fun read(length: Long): ArrayBuffer {
    val remaining = (this.length - position).coerceAtLeast(0)
    val capacity = minOf(length, remaining, Int.MAX_VALUE.toLong()).toInt()
    if (capacity == 0) return ArrayBuffer.allocate(0)
    val result = ArrayBuffer.allocate(capacity)
    val buffer = result.getBuffer(copyIfNeeded = false)
    while (buffer.hasRemaining()) {
      val count = io("Read asset") { channel.read(buffer) }
      if (count <= 0) break
      position += count
    }
    if (!buffer.hasRemaining()) return result
    buffer.flip()
    return ArrayBuffer.copy(buffer)
  }

  override fun write(contents: ArrayBuffer) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The app bundle is read-only")
  }

  override fun truncate(size: Long) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The app bundle is read-only")
  }

  override fun close() {
    io("Close asset") { stream.close() }
  }

  private inline fun <T> io(operation: String, call: () -> T): T = try {
    call()
  } catch (error: IOException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: ${error.message ?: "I/O error"}", error)
  }
}
