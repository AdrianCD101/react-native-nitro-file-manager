package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

/**
 * Only closing differs from [DescriptorHandle]: the `ParcelFileDescriptor` owns the descriptor.
 * [open] rejects a pipe up front rather than failing on the first read.
 */
internal class ContentHandle private constructor(
  private val descriptor: ParcelFileDescriptor,
) : FileHandleBackend by DescriptorHandle(descriptor.fileDescriptor) {
  companion object {
    /** Any rejection closes the descriptor, since the caller has nothing left to own. */
    fun open(descriptor: ParcelFileDescriptor, mode: FileOpenMode): ContentHandle {
      if (!isSeekable(descriptor)) {
        runCatching { descriptor.close() }
        throw FileSystemException(
          FileSystemErrorCode.IO_ERROR,
          "Open document: the provider served a stream that cannot seek; read it with text(), bytes(), or a stream instead",
        )
      }
      if (mode == FileOpenMode.APPEND) {
        try {
          Os.lseek(descriptor.fileDescriptor, 0, OsConstants.SEEK_END)
        } catch (error: ErrnoException) {
          runCatching { descriptor.close() }
          throw FileSystemException.errno("Seek to end of document", error)
        }
      }
      return ContentHandle(descriptor)
    }

    /** Any rejection closes the descriptor. */
    fun openSequential(descriptor: ParcelFileDescriptor): FileHandleBackend =
      if (isSeekable(descriptor)) ContentHandle(descriptor) else PipeReadHandle(descriptor)

    /** Any failure other than `ESPIPE` closes the descriptor and throws. */
    private fun isSeekable(descriptor: ParcelFileDescriptor): Boolean {
      try {
        Os.lseek(descriptor.fileDescriptor, 0, OsConstants.SEEK_CUR)
        return true
      } catch (error: ErrnoException) {
        if (error.errno == OsConstants.ESPIPE) return false
        runCatching { descriptor.close() }
        throw FileSystemException.errno("Open document", error)
      }
    }
  }

  override fun close() = descriptor.closeDocument()
}
