package com.margelo.nitro.nitrofilemanager

import android.webkit.MimeTypeMap
import java.util.Locale

/**
 * MediaStore rewrites a display name's extension to match the row's MIME type; the name the app
 * passes must be the name the user sees (ADR 0015).
 */
internal object PublishMimeType {
  /** The type under which MediaStore leaves every display name as given. */
  private const val GENERIC = "application/octet-stream"

  /** [GENERIC] unless [name]'s extension agrees with [sourceMime], by MediaStore's own check. */
  fun forName(name: String, sourceMime: String?): String {
    if (sourceMime == null) return GENERIC
    val extension = extensionOf(name) ?: return GENERIC
    val map = MimeTypeMap.getSingleton()
    val agrees = sourceMime.equals(map.getMimeTypeFromExtension(extension), ignoreCase = true) ||
      extension.equals(map.getExtensionFromMimeType(sourceMime.lowercase(Locale.ROOT)), ignoreCase = true)
    return if (agrees) sourceMime else GENERIC
  }

  /** As in MediaStore, a leading dot starts no extension. */
  private fun extensionOf(name: String): String? {
    val dot = name.lastIndexOf('.')
    if (dot <= 0 || dot == name.lastIndex) return null
    return name.substring(dot + 1).lowercase(Locale.ROOT)
  }
}
