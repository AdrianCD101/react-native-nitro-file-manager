package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.ParcelFileDescriptor
import android.system.Os
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.io

/**
 * A read-only `FileHandle` over a provider stream that cannot seek, such as a pipe. It reads
 * front to back and knows only how far it has read, which is all `readableStream()` needs.
 * `open()` still rejects such a stream ([ContentHandle.open]), since a handle promises seeking.
 */
internal class PipeReadHandle(private val descriptor: ParcelFileDescriptor) : FileHandleBackend {
  private var position = 0L

  override fun offset(): Long = position

  override fun seek(offset: Long) {
    throw cannotSeek("Seek document")
  }

  override fun size(): Long {
    throw cannotSeek("Read document size")
  }

  /** Reads until [length] bytes arrive or the stream ends, since a pipe can return fewer per read. */
  override fun read(length: Long): ArrayBuffer {
    val capacity = minOf(length, Int.MAX_VALUE.toLong()).toInt()
    if (capacity == 0) return ArrayBuffer.allocate(0)
    val result = ArrayBuffer.allocate(capacity)
    val buffer = result.getBuffer(copyIfNeeded = false)
    while (buffer.hasRemaining()) {
      val count = io("Read document") { Os.read(descriptor.fileDescriptor, buffer) }
      if (count <= 0) break
    }
    position += buffer.position()
    if (!buffer.hasRemaining()) return result
    buffer.flip()
    return ArrayBuffer.copy(buffer)
  }

  override fun write(contents: ArrayBuffer) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The file handle was not opened for writing")
  }

  override fun truncate(size: Long) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The file handle was not opened for writing")
  }

  override fun close() = descriptor.closeDocument()

  private fun cannotSeek(operation: String) =
    FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: the provider served a stream that cannot seek")
}
