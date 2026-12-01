package com.margelo.nitro.nitrofilemanager

import java.io.ByteArrayOutputStream
import java.nio.charset.Charset

/** The file name a `Content-Disposition` header gives: `filename*` (RFC 5987) wins over `filename`. */
internal object ContentDisposition {
  fun fileName(header: String?): String? {
    val parameters = parameters(header ?: return null)
    val extended = parameters["filename*"]?.let(::decodeExtended)
    if (!extended.isNullOrEmpty()) return extended
    return parameters["filename"]?.takeIf { it.isNotEmpty() }
  }

  /** Parameters after the disposition type, by lowercase name; the first of a repeated name wins. */
  private fun parameters(header: String): Map<String, String> {
    val result = HashMap<String, String>()
    var cursor = header.indexOf(';')
    while (cursor >= 0) {
      val equals = header.indexOf('=', cursor + 1)
      if (equals < 0) break
      val name = header.substring(cursor + 1, equals).trim().lowercase()
      val (value, end) = value(header, equals + 1)
      result.putIfAbsent(name, value)
      cursor = header.indexOf(';', end)
    }
    return result
  }

  /** A token or quoted string starting at [start], and the index just past it. */
  private fun value(header: String, start: Int): Pair<String, Int> {
    var cursor = start
    while (cursor < header.length && header[cursor] == ' ') cursor++
    if (cursor < header.length && header[cursor] == '"') return quoted(header, cursor + 1)
    val end = header.indexOf(';', cursor).let { if (it < 0) header.length else it }
    return header.substring(cursor, end).trim() to end
  }

  /** The quoted string whose text starts at [start], unescaped, and the index of its closing quote. */
  private fun quoted(header: String, start: Int): Pair<String, Int> {
    val text = StringBuilder()
    var cursor = start
    while (cursor < header.length && header[cursor] != '"') {
      if (header[cursor] == '\\' && cursor + 1 < header.length) cursor++
      text.append(header[cursor])
      cursor++
    }
    return text.toString() to cursor
  }

  /** `charset'language'percent-encoded`; null when malformed or in an unsupported charset. */
  private fun decodeExtended(value: String): String? {
    val parts = value.split('\'', limit = 3)
    if (parts.size != 3) return null
    val charset = try {
      Charset.forName(parts[0])
    } catch (_: IllegalArgumentException) {
      return null
    }
    val bytes = percentDecoded(parts[2]) ?: return null
    return String(bytes, charset)
  }

  private fun percentDecoded(text: String): ByteArray? {
    val bytes = ByteArrayOutputStream()
    var index = 0
    while (index < text.length) {
      val character = text[index]
      if (character != '%') {
        bytes.write(character.code)
        index++
        continue
      }
      if (index + 2 >= text.length) return null
      val byte = text.substring(index + 1, index + 3).toIntOrNull(16) ?: return null
      bytes.write(byte)
      index += 3
    }
    return bytes.toByteArray()
  }
}
