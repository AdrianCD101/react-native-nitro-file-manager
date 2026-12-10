package com.margelo.nitro.nitrofilemanager

import okio.Buffer
import okio.ForwardingSink
import okio.Sink
import java.io.IOException

/** A failed write is `ioError` with a fixed message, so no library storage path reaches JS. */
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
    fun failure(cause: Throwable) = FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot write the upload's snapshot", cause)
  }
}
