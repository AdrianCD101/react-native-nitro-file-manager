package com.margelo.nitro.nitrofilemanager

/**
 * Standard-alphabet base64 with the iOS rules: whitespace is ignored and padding
 * is optional; the URL-safe alphabet, stray characters, content after padding,
 * and impossible lengths reject with `invalidArgument`. Hand-rolled because
 * `android.util.Base64` is lenient and `java.util.Base64` needs API 26.
 */
object FileSystemBase64 {
  private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

  fun decode(input: String): ByteArray {
    val compact = StringBuilder(input.length)
    for (char in input) if (!char.isWhitespace()) compact.append(char)
    when (compact.length % 4) {
      1 -> throw invalid("Base64 input has an impossible length")
      2 -> compact.append("==")
      3 -> compact.append('=')
    }
    val output = ByteArray(compact.length / 4 * 3)
    var written = 0
    var quartet = 0
    while (quartet < compact.length) {
      val last = quartet + 4 == compact.length
      var bits = 0
      var padding = 0
      for (offset in 0 until 4) {
        val char = compact[quartet + offset]
        if (char == '=') {
          // Padding only closes the final quartet, and only in its last two slots.
          if (!last || offset < 2) throw invalid("Base64 input is not valid")
          padding += 1
          bits = bits shl 6
        } else {
          if (padding > 0) throw invalid("Base64 input is not valid")
          val value = ALPHABET.indexOf(char)
          if (value < 0) throw invalid("Base64 input is not valid")
          bits = (bits shl 6) or value
        }
      }
      output[written++] = (bits ushr 16).toByte()
      if (padding < 2) output[written++] = (bits ushr 8).toByte()
      if (padding < 1) output[written++] = bits.toByte()
      quartet += 4
    }
    return if (written == output.size) output else output.copyOf(written)
  }

  fun encode(bytes: ByteArray): String {
    val output = StringBuilder((bytes.size + 2) / 3 * 4)
    var index = 0
    while (index < bytes.size) {
      val remaining = bytes.size - index
      val b0 = bytes[index].toInt() and 0xff
      val b1 = if (remaining > 1) bytes[index + 1].toInt() and 0xff else 0
      val b2 = if (remaining > 2) bytes[index + 2].toInt() and 0xff else 0
      output.append(ALPHABET[b0 ushr 2])
      output.append(ALPHABET[((b0 and 0x03) shl 4) or (b1 ushr 4)])
      output.append(if (remaining > 1) ALPHABET[((b1 and 0x0f) shl 2) or (b2 ushr 6)] else '=')
      output.append(if (remaining > 2) ALPHABET[b2 and 0x3f] else '=')
      index += 3
    }
    return output.toString()
  }

  private fun invalid(message: String) = FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, message)
}
