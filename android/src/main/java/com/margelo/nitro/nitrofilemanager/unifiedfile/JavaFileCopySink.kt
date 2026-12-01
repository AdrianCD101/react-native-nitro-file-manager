package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.FileDescriptor
import java.nio.ByteBuffer

/** Keeps one destination descriptor open when a provider or asset supplies the source. */
internal object JavaFileCopySink {
  fun copy(source: UnifiedFile, destination: JavaFile, overwrite: Boolean, control: FileCopyControl) {
    control.beforeStep()
    val existed = JavaFileIO.lstatOrNull(destination.location.path, "Inspect copy destination") != null
    val exclusive = if (overwrite) 0 else OsConstants.O_EXCL
    val output = JavaFileIO.openRegular(destination.location.path, "Create file",
      OsConstants.O_WRONLY or OsConstants.O_CREAT or exclusive, JavaFileIO.MODE_FILE)
    JavaFileIO.closing(output) {
      if (!existed) control.didCreate()
      if (overwrite) JavaFileIO.io("Truncate file") { Os.ftruncate(output, 0) }
      source.forEachChunk(control.readControl) { chunk ->
        // Writing drains the buffer, so count it first.
        val count = chunk.remaining()
        writeChunk(output, chunk, control)
        control.afterChunk(count)
      }
    }
  }

  private fun writeChunk(output: FileDescriptor, chunk: ByteBuffer, control: FileCopyControl) {
    while (chunk.hasRemaining()) {
      control.beforeStep()
      val count = JavaFileIO.io("Write file") { Os.write(output, chunk) }
      if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Write made no progress")
    }
  }
}
