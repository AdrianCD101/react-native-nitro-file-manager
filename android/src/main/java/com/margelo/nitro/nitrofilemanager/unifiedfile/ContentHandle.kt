package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.IOException

/**
 * A `FileHandle` over a descriptor served by a content provider. Byte operations
 * are the `file://` ones on the underlying descriptor; only closing differs, since
 * the `ParcelFileDescriptor` owns the descriptor and must be closed itself. Every
 * operation needs a seekable descriptor, so [open] rejects a provider that serves
 * a pipe before the handle is returned rather than failing on the first read.
 */
internal class ContentHandle private constructor(
  private val descriptor: ParcelFileDescriptor,
) : FileHandleBackend by DescriptorHandle(descriptor.fileDescriptor) {
  companion object {
    /**
     * Wrap a descriptor the provider served for [mode]. A non-seekable descriptor
     * (a pipe or socket, `ESPIPE`) is closed and rejected as `ioError`; `append`
     * starts at the end. Any rejection closes the descriptor, since the caller
     * has nothing left to own.
     */
    fun open(descriptor: ParcelFileDescriptor, mode: FileOpenMode): ContentHandle {
      try {
        Os.lseek(descriptor.fileDescriptor, 0, OsConstants.SEEK_CUR)
      } catch (error: ErrnoException) {
        runCatching { descriptor.close() }
        if (error.errno == OsConstants.ESPIPE) {
          throw FileSystemException(
            FileSystemErrorCode.IO_ERROR,
            "Open document: the provider served a stream that cannot seek; read it with text(), bytes(), or a stream instead",
            error,
          )
        }
        throw FileSystemException.errno("Open document", error)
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
  }

  override fun close() {
    try {
      descriptor.close()
    } catch (error: IOException) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Close document: ${error.message ?: "I/O error"}", error)
    }
  }
}
