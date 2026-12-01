package com.margelo.nitro.nitrofilemanager

import android.webkit.MimeTypeMap
import java.util.Locale

/**
 * The MIME type a published Downloads row carries. MediaStore changes a display name's extension
 * to match the row's MIME type, so `Invoice` from a text source would reach the user as
 * `Invoice.txt`. The name the app passes is the name the user sees (ADR 0015).
 */
internal object PublishMimeType {
  /** The type under which MediaStore leaves every display name as given. */
  private const val GENERIC = "application/octet-stream"

  /**
   * [sourceMime] when [name]'s extension agrees with it, otherwise [GENERIC], which also covers an
   * unknown source type. They agree when [MimeTypeMap] maps the lowercased extension to
   * [sourceMime], or maps [sourceMime] to the extension: the check MediaStore makes before it
   * changes the extension.
   */
  fun forName(name: String, sourceMime: String?): String {
    if (sourceMime == null) return GENERIC
    val extension = extensionOf(name) ?: return GENERIC
    val map = MimeTypeMap.getSingleton()
    val agrees = sourceMime.equals(map.getMimeTypeFromExtension(extension), ignoreCase = true) ||
      extension.equals(map.getExtensionFromMimeType(sourceMime.lowercase(Locale.ROOT)), ignoreCase = true)
    return if (agrees) sourceMime else GENERIC
  }

  /** The lowercased text after [name]'s last dot. As in MediaStore, a leading dot starts no extension. */
  private fun extensionOf(name: String): String? {
    val dot = name.lastIndexOf('.')
    if (dot <= 0 || dot == name.lastIndex) return null
    return name.substring(dot + 1).lowercase(Locale.ROOT)
  }
}
