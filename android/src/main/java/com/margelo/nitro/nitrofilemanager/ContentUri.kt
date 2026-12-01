package com.margelo.nitro.nitrofilemanager

import android.net.Uri

/**
 * A validated `content://` URI. Provider URIs are opaque: document IDs and path
 * segments carry provider-specific encoding, so unlike [FileUri] nothing is
 * decoded, normalized, or re-encoded and the spelling JS supplied is the canonical
 * one, except that the scheme is lowercased. A provider authority is required, a
 * fragment is rejected, and control characters are rejected as they are for
 * `file://`. Queries are kept: some providers use them.
 */
class ContentUri private constructor(val value: Uri) {
  val uri: String get() = value.toString()

  /** The last path segment, decoded, when the provider reports no display name. */
  val lastSegment: String? get() = value.lastPathSegment

  override fun toString(): String = uri

  companion object {
    /** Validate a JS-supplied URI whose scheme is already known to be `content`. Throws [FileSystemException]. */
    fun parse(uri: String): ContentUri {
      if (uri.any { it.code < 32 || it.code == 127 }) throw invalid("Invalid content URI")
      val colon = uri.indexOf(':')
      if (colon < 0 || !uri.substring(0, colon).equals("content", ignoreCase = true)) {
        throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Expected a content:// URI")
      }
      if (uri.contains('#')) throw invalid("Content URIs cannot carry a fragment")
      val canonical = Uri.parse("content" + uri.substring(colon))
      if (canonical.authority.isNullOrEmpty()) throw invalid("Content URIs need a provider authority")
      return ContentUri(canonical)
    }

    private fun invalid(message: String) = FileSystemException(FileSystemErrorCode.INVALID_PATH, message)
  }
}
