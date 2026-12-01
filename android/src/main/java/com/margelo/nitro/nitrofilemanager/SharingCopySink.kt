package com.margelo.nitro.nitrofilemanager

import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO
import java.io.Closeable
import java.io.File
import java.io.FileDescriptor
import java.nio.ByteBuffer

/** [index] is the attachment's position in the request, read only by the test fault seam. */
internal class SharingCopySink(output: File, private val index: Int) : Closeable {
  private var descriptor: FileDescriptor? = Os.open(output.path,
    OsConstants.O_WRONLY or OsConstants.O_CREAT or OsConstants.O_EXCL or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 384)

  fun write(bytes: ByteBuffer, operation: HybridSharingOperation, progress: SharingProgressReporter) {
    val output = checkNotNull(descriptor)
    SharingFaultSeams.attachmentWillWrite(index)
    while (bytes.hasRemaining()) {
      operation.requireRunning()
      val count = JavaFileIO.io("Write share attachment") { Os.write(output, bytes) }
      if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Share attachment write made no progress")
      progress.wrote(count)
    }
  }

  override fun close() {
    val output = descriptor ?: return
    descriptor = null
    Os.close(output)
  }
}
