package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.io
import java.io.FileDescriptor

/** A `FileHandle` over a `file://` descriptor: `lseek`, `fstat`, `read`, `write`, and `ftruncate` through `android.system.Os`. */
internal class DescriptorHandle(private val descriptor: FileDescriptor) : FileHandleBackend {
  override fun offset(): Long = io("Read file offset") { Os.lseek(descriptor, 0, OsConstants.SEEK_CUR) }

  override fun seek(offset: Long) {
    io("Seek file") { Os.lseek(descriptor, offset, OsConstants.SEEK_SET) }
  }

  override fun size(): Long = io("Read file size") { Os.fstat(descriptor) }.st_size

  override fun read(length: Long): ArrayBuffer {
    val remaining = (size() - offset()).coerceAtLeast(0)
    val capacity = minOf(length, remaining, Int.MAX_VALUE.toLong()).toInt()
    if (capacity == 0) return ArrayBuffer.allocate(0)
    val result = ArrayBuffer.allocate(capacity)
    val buffer = result.getBuffer(copyIfNeeded = false)
    while (buffer.hasRemaining()) {
      val count = io("Read file") { Os.read(descriptor, buffer) }
      if (count <= 0) break
    }
    if (!buffer.hasRemaining()) return result
    // The file shrank between the size check and the read: return exactly what was read.
    buffer.flip()
    return ArrayBuffer.copy(buffer)
  }

  override fun write(contents: ArrayBuffer) {
    val buffer = contents.getBuffer(copyIfNeeded = false)
    while (buffer.hasRemaining()) {
      val count = io("Write file") { Os.write(descriptor, buffer) }
      if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Write made no progress")
    }
  }

  /** `ftruncate` extends as well as shrinks, unlike `FileChannel.truncate`, and leaves the position alone. */
  override fun truncate(size: Long) {
    io("Truncate file") { resize(size) }
    if (offset() > size) seek(size)
  }

  override fun close() {
    io("Close file") { Os.close(descriptor) }
  }

  /**
   * The size and the access mode are checked before this call, so `EINVAL` means this
   * descriptor cannot be resized, such as one a provider opened read-only, not that a
   * path is invalid. Every other errno, `EINTR` included, is left to [io].
   */
  private fun resize(size: Long) {
    try {
      Os.ftruncate(descriptor, size)
    } catch (error: ErrnoException) {
      if (error.errno != OsConstants.EINVAL) throw error
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Truncate file: this file cannot be resized", error)
    }
  }
}
