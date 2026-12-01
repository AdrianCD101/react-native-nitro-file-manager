package com.margelo.nitro.nitrofilemanager.unifiedfile

import java.io.InputStream
import java.nio.ByteBuffer

/** All chunked backends check cancellation in the same bounded read loop. */
internal object FileReadChunks {
  fun stream(stream: InputStream, control: FileReadControl?, action: (ByteBuffer) -> Unit) {
    val bytes = ByteArray(JavaFileIO.CHUNK_SIZE)
    forEach(control, {
      val count = stream.read(bytes)
      if (count < 0) return@forEach null
      return@forEach ByteBuffer.wrap(bytes, 0, count)
    }, action)
  }

  fun descriptor(control: FileReadControl?, read: (ByteBuffer) -> Int, action: (ByteBuffer) -> Unit) {
    val buffer = ByteBuffer.allocateDirect(JavaFileIO.CHUNK_SIZE)
    forEach(control, {
      buffer.clear()
      if (read(buffer) <= 0) return@forEach null
      buffer.flip()
      return@forEach buffer
    }, action)
  }

  private fun forEach(control: FileReadControl?, read: () -> ByteBuffer?, action: (ByteBuffer) -> Unit) {
    while (true) {
      control?.beforeRead?.invoke()
      val chunk = read() ?: return
      action(chunk)
    }
  }
}
