package com.margelo.nitro.nitrofilemanager

import android.net.Uri

/**
 * Provider URIs are opaque: unlike [FileUri], nothing but the scheme is normalized. Fragments and
 * control characters are rejected; queries are kept, as some providers use them.
 */
class ContentUri private constructor(val value: Uri) {
  val uri: String get() = value.toString()

  /** For when the provider reports no display name. */
  val lastSegment: String? get() = value.lastPathSegment

  override fun toString(): String = uri

  companion object {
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
