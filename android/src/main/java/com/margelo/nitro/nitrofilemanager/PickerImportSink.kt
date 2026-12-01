package com.margelo.nitro.nitrofilemanager

import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO
import java.io.Closeable
import java.io.File
import java.io.FileDescriptor

/** An exclusively created request-owned file. The descriptor has exactly one close attempt. */
internal class PickerImportSink(output: File) : Closeable {
  private var descriptor: FileDescriptor? = JavaFileIO.io("Create picker import") {
    Os.open(output.path, OsConstants.O_WRONLY or OsConstants.O_CREAT or OsConstants.O_EXCL or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 384)
  }
  private val ordinal = PickerTestSeams.sinkOpened()

  fun write(bytes: ByteArray, count: Int, operation: HybridPickerOperation) {
    val descriptor = checkNotNull(descriptor)
    var offset = 0
    while (offset < count) {
      operation.requireRunning()
      val written = JavaFileIO.io("Write picker import") {
        PickerTestSeams.beforeWrite(ordinal)
        Os.write(descriptor, bytes, offset, count - offset)
      }
      if (written <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The import write made no progress")
      offset += written
    }
  }

  override fun close() {
    val opened = descriptor ?: return
    descriptor = null
    // Retrying close after EINTR can close a descriptor reused by another thread.
    Os.close(opened)
  }
}
