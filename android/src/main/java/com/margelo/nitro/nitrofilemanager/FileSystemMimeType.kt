package com.margelo.nitro.nitrofilemanager

import android.webkit.MimeTypeMap

object FileSystemMimeType {
  fun fromName(name: String): String? {
    val extension = name.substringAfterLast('.', missingDelimiterValue = "")
    if (extension.isEmpty()) return null
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase())
  }
}
