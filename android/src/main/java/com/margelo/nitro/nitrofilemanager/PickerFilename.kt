package com.margelo.nitro.nitrofilemanager

internal object PickerFilename {
  fun safe(displayName: String?): String {
    if (displayName.isNullOrBlank() || displayName == "." || displayName == ".." ||
      displayName.any { it == '/' || it == '\\' || it.code < 32 || it.code == 127 } ||
      displayName.toByteArray(Charsets.UTF_8).size > 255
    ) return "document"
    return displayName
  }
}
