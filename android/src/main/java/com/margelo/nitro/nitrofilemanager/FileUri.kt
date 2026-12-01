package com.margelo.nitro.nitrofilemanager

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets

/**
 * A validated, lexically normalized path-shaped URI: `file://` for the local
 * filesystem or `asset://` for the app bundle. Mirrors the iOS
 * `URL.fileSystemURL` rules: absolute path, empty or `localhost` authority, no
 * query or fragment, no control characters, well-formed percent escapes that
 * never encode NUL or `/`, decoded exactly once, and `.` / `..` resolved without
 * touching the disk so symlinks are never followed during parsing.
 *
 * [path] is the decoded absolute path; [uri] re-encodes it with the RFC 3986
 * path character set so the spelling is stable regardless of how the caller
 * escaped it. Directory URIs end in `/`.
 */
class FileUri private constructor(val path: String, val isDirectory: Boolean, val scheme: String) {
  val uri: String = "$scheme://" + encodePath(path) + if (isDirectory && path != "/") "/" else ""

  /** Last path component, decoded. Empty for the filesystem root. */
  val basename: String = path.substringAfterLast('/', missingDelimiterValue = "")

  /** The containing directory, or null for the filesystem root. */
  val parent: FileUri?
    get() {
      if (path == "/") return null
      val end = path.lastIndexOf('/')
      return FileUri(if (end == 0) "/" else path.substring(0, end), isDirectory = true, scheme)
    }

  /** Append one already validated single component. */
  fun child(name: String, isDirectory: Boolean): FileUri =
    FileUri(if (path == "/") "/$name" else "$path/$name", isDirectory, scheme)

  override fun toString(): String = uri

  companion object {
    /** Wrap an absolute local path that did not come from JS (sandbox directories). */
    fun fromPath(path: String, isDirectory: Boolean): FileUri =
      FileUri(normalize(path), isDirectory, scheme = "file")

    /**
     * Validate and normalize a JS-supplied URI whose scheme is [scheme]. Throws
     * [FileSystemException] on any defect. The resolver dispatches on the scheme first.
     */
    fun parse(uri: String, isDirectory: Boolean = false, scheme: String = "file"): FileUri {
      val colon = uri.indexOf(':')
      if (colon < 0) throw invalid("Expected an absolute $scheme:// URI")
      if (!uri.substring(0, colon).equals(scheme, ignoreCase = true)) {
        throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Only file://, content://, and asset:// URIs are supported")
      }
      val suffix = uri.substring(colon + 1)
      if (!suffix.startsWith("//") || uri.contains('?') || uri.contains('#') ||
        uri.any { it.code < 32 || it.code == 127 }
      ) {
        throw invalid("Invalid file URI")
      }
      val location = suffix.substring(2)
      val slash = location.indexOf('/')
      if (slash < 0) throw invalid("Expected an absolute file path")
      val authority = location.substring(0, slash)
      if (authority.isNotEmpty() && !authority.equals("localhost", ignoreCase = true)) {
        throw invalid("File authority must be empty or localhost")
      }
      return FileUri(normalize(decodePath(location.substring(slash))), isDirectory, scheme.lowercase())
    }

    /** The scheme of a URI in lowercase, or null when it has none. Used for backend dispatch. */
    fun schemeOf(uri: String): String? {
      val colon = uri.indexOf(':')
      return if (colon < 0) null else uri.substring(0, colon).lowercase()
    }

    private fun invalid(message: String) = FileSystemException(FileSystemErrorCode.INVALID_PATH, message)

    /** Decode percent escapes exactly once; the result must be valid UTF-8. */
    private fun decodePath(encoded: String): String {
      val bytes = encoded.toByteArray(StandardCharsets.UTF_8)
      val decoded = ByteBuffer.allocate(bytes.size)
      var index = 0
      while (index < bytes.size) {
        val byte = bytes[index]
        if (byte == '%'.code.toByte()) {
          val high = if (index + 1 < bytes.size) hexValue(bytes[index + 1]) else -1
          val low = if (index + 2 < bytes.size) hexValue(bytes[index + 2]) else -1
          if (high < 0 || low < 0) throw invalid("Invalid percent escape, encoded slash, or NUL")
          val value = high * 16 + low
          if (value == 0 || value == '/'.code) throw invalid("Invalid percent escape, encoded slash, or NUL")
          decoded.put(value.toByte())
          index += 3
        } else {
          decoded.put(byte)
          index += 1
        }
      }
      decoded.flip()
      return try {
        StandardCharsets.UTF_8.newDecoder()
          .onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT)
          .decode(decoded)
          .toString()
      } catch (error: CharacterCodingException) {
        throw invalid("Path is not valid UTF-8")
      }
    }

    private fun hexValue(byte: Byte): Int = when (val char = byte.toInt().toChar()) {
      in '0'..'9' -> char - '0'
      in 'a'..'f' -> char - 'a' + 10
      in 'A'..'F' -> char - 'A' + 10
      else -> -1
    }

    /** Resolve `.` and `..` lexically and collapse repeated separators. */
    private fun normalize(path: String): String {
      val components = ArrayList<String>()
      for (component in path.split('/')) {
        when (component) {
          "", "." -> continue
          ".." -> if (components.isNotEmpty()) components.removeAt(components.size - 1)
          else -> components.add(component)
        }
      }
      return "/" + components.joinToString("/")
    }

    // RFC 3986 pchar minus ";" and plus "/", matching Foundation's urlPathAllowed set.
    private const val PATH_ALLOWED = "-._~!$&'()*+,:=@/"

    private fun encodePath(path: String): String {
      val output = StringBuilder(path.length + 16)
      for (byte in path.toByteArray(StandardCharsets.UTF_8)) {
        val value = byte.toInt() and 0xff
        val char = value.toChar()
        if (value < 128 && (char.isLetterOrDigit() || PATH_ALLOWED.indexOf(char) >= 0)) {
          output.append(char)
        } else {
          output.append('%').append(HEX[value ushr 4]).append(HEX[value and 0x0f])
        }
      }
      return output.toString()
    }

    private val HEX = "0123456789ABCDEF".toCharArray()
  }
}
