package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.FileReadControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import okhttp3.MediaType
import okhttp3.RequestBody
import okio.BufferedSink

/** Streams a file of any backend, `content://` and `asset://` included, as a request body. */
internal class UnifiedFileRequestBody(
  private val file: UnifiedFile,
  /** Null when the backend cannot tell, as for a compressed asset; the body is then chunked. */
  private val size: Long?,
  private val type: MediaType?,
  private val operation: HybridTransferOperation,
) : RequestBody() {
  override fun contentType(): MediaType? = type

  override fun contentLength(): Long = size ?: -1L

  override fun writeTo(sink: BufferedSink) {
    file.forEachChunk(FileReadControl(operation::requireActive, null)) { chunk ->
      while (chunk.hasRemaining()) sink.write(chunk)
    }
  }
}
