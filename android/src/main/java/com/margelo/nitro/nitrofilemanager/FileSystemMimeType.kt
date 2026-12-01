package com.margelo.nitro.nitrofilemanager

import android.webkit.MimeTypeMap

object FileSystemMimeType {
  /** The MIME type the platform associates with [name]'s extension, or null when it has none. */
  fun fromName(name: String): String? {
    val extension = name.substringAfterLast('.', missingDelimiterValue = "")
    if (extension.isEmpty()) return null
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase())
  }
}
