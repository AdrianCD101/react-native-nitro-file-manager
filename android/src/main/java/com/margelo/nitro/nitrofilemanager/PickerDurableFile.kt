package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO
import java.io.File
import java.io.FileDescriptor
import java.io.FileInputStream

/** Checked atomic replacement. Android AtomicFile.finishWrite logs some sync/rename
 * failures rather than throwing, which cannot establish a durable grant obligation. */
internal class PickerDurableFile(private val directory: File) {
  private val file = File(directory, "registrations.json")
  private val pending = File(directory, "registrations.pending")

  init {
    try { Os.mkdir(directory.path, 448) } catch (error: ErrnoException) {
      if (error.errno != OsConstants.EEXIST) throw error
    }
    if (!OsConstants.S_ISDIR(Os.lstat(directory.path).st_mode)) {
      throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "The picker registration store must be a real directory")
    }
    // A previous mkdir may have succeeded before its parent fsync failed. EEXIST
    // does not prove durability, so every initialization repeats this barrier.
    syncDirectory(directory.parentFile ?: throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "Missing registration parent"))
  }

  fun read(): ByteArray? {
    val descriptor = try {
      Os.open(file.path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 0)
    } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) return null
      throw error
    }
    return closing(descriptor) {
      requireRegular(descriptor)
      // On Android a FileDescriptor constructor borrows the FD. closing() owns it.
      FileInputStream(descriptor).use { it.readBytes() }
    }
  }

  fun write(bytes: ByteArray) {
    // An interrupted previous write is not a registration. Remove only the fixed
    // pending leaf; never delete/replace the committed file until rename succeeds.
    try { Os.remove(pending.path) } catch (error: ErrnoException) {
      if (error.errno != OsConstants.ENOENT) throw error
    }
    val descriptor = Os.open(pending.path, OsConstants.O_WRONLY or OsConstants.O_CREAT or OsConstants.O_EXCL or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 384)
    closing(descriptor) {
      requireRegular(descriptor)
      var offset = 0
      while (offset < bytes.size) {
        val count = JavaFileIO.io("Write picker registrations") { Os.write(descriptor, bytes, offset, bytes.size - offset) }
        if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The registration write made no progress")
        offset += count
      }
      Os.fsync(descriptor)
    }
    PickerTestSeams.registryWriteWillRename()
    Os.rename(pending.path, file.path)
    syncDirectory(directory)
  }

  private fun syncDirectory(directory: File) {
    val descriptor = Os.open(directory.path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 0)
    closing(descriptor) {
      if (!OsConstants.S_ISDIR(Os.fstat(descriptor).st_mode)) {
        throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "The registration store is not a directory")
      }
      Os.fsync(descriptor)
    }
  }

  private fun requireRegular(descriptor: FileDescriptor) {
    if (!OsConstants.S_ISREG(Os.fstat(descriptor).st_mode)) {
      throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "The picker registration record must be a regular file")
    }
  }

  private inline fun <T> closing(descriptor: FileDescriptor, work: () -> T): T {
    val value = try { work() } catch (error: Throwable) {
      try { Os.close(descriptor) } catch (close: Throwable) { error.addSuppressed(close) }
      throw error
    }
    Os.close(descriptor)
    return value
  }
}
