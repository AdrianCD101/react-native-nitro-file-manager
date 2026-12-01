package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.FileReadControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import okhttp3.MediaType
import okhttp3.RequestBody
import okio.BufferedSink

/**
 * The source of a background upload as the file part of its snapshot, read from any backend.
 * [beforeRead] runs before each chunk, so a cancel or a stopped job ends the copy soon.
 */
internal class BackgroundUploadSourceBody(
  private val file: UnifiedFile,
  /** Null when the backend cannot tell, as for a compressed asset. */
  private val size: Long?,
  private val type: MediaType?,
  private val beforeRead: () -> Unit,
) : RequestBody() {
  override fun contentType(): MediaType? = type

  override fun contentLength(): Long = size ?: -1L

  override fun writeTo(sink: BufferedSink) {
    file.forEachChunk(FileReadControl(beforeRead, null)) { chunk ->
      while (chunk.hasRemaining()) sink.write(chunk)
    }
  }
}
