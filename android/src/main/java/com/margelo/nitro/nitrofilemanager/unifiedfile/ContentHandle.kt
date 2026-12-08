package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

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

    /**
     * Wrap a descriptor the provider served for reading front to back, as `readableStream()`
     * reads: a seekable one as [open] does, and a stream that cannot seek as a [PipeReadHandle].
     * Any rejection closes the descriptor.
     */
    fun openSequential(descriptor: ParcelFileDescriptor): FileHandleBackend =
      if (isSeekable(descriptor)) ContentHandle(descriptor) else PipeReadHandle(descriptor)

    /**
     * Whether [descriptor] can seek: `false` for a pipe or socket (`ESPIPE`). Any other
     * failure closes the descriptor and throws.
     */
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
