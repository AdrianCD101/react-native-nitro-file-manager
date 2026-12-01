package com.margelo.nitro.nitrofilemanager

import okio.Buffer
import okio.ForwardingSink
import okio.Sink
import java.io.IOException

/**
 * The file a background upload's snapshot is written to. A write that fails is `ioError` with a
 * fixed message, so no path of the library's own storage reaches JS; a failure to read the
 * source keeps its own code.
 */
internal class BackgroundUploadSnapshotSink(delegate: Sink) : ForwardingSink(delegate) {
  override fun write(source: Buffer, byteCount: Long) = writing { super.write(source, byteCount) }

  override fun flush() = writing { super.flush() }

  override fun close() = writing { super.close() }

  private inline fun writing(work: () -> Unit) {
    try {
      work()
    } catch (error: IOException) {
      throw failure(error)
    }
  }

  companion object {
    /** The error of a snapshot file that cannot be opened or written. */
    fun failure(cause: Throwable) = FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot write the upload's snapshot", cause)
  }
}
