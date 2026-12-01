package com.margelo.nitro.nitrofilemanager

import okhttp3.MediaType
import okhttp3.RequestBody
import okio.Buffer
import okio.BufferedSink
import okio.ForwardingSink
import okio.buffer

/** Reports the running count of bytes written, multipart framing included, to [onSent]. */
internal class CountingRequestBody(
  private val delegate: RequestBody,
  private val onSent: (sent: Long) -> Unit,
) : RequestBody() {
  override fun contentType(): MediaType? = delegate.contentType()

  override fun contentLength(): Long = delegate.contentLength()

  override fun writeTo(sink: BufferedSink) {
    var sent = 0L
    val counting = object : ForwardingSink(sink) {
      override fun write(source: Buffer, byteCount: Long) {
        super.write(source, byteCount)
        sent += byteCount
        onSent(sent)
      }
    }.buffer()
    delegate.writeTo(counting)
    counting.flush()
  }
}
