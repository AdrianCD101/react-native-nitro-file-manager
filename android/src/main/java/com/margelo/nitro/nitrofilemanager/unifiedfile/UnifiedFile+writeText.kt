package com.margelo.nitro.nitrofilemanager.unifiedfile

import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets

/** Write [text] as UTF-8. */
fun UnifiedFile.writeText(text: String, append: Boolean) {
  write(ByteBuffer.wrap(text.toByteArray(StandardCharsets.UTF_8)), append)
}
