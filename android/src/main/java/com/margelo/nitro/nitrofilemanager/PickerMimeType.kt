package com.margelo.nitro.nitrofilemanager

/** Validation of the MIME strings a pick request filters on. */
internal object PickerMimeType {
  private val topLevels = setOf("application", "audio", "font", "image", "message", "model", "multipart", "text", "video")
  private val generic = setOf(
    "application/octet-stream", "binary/octet-stream", "application/binary", "application/x-binary",
    "application/unknown", "application/x-unknown", "unknown/unknown", "application/download",
    "application/x-download", "application/force-download",
  )

  /** Reject anything that is not `type/subtype` or a `type` followed by a slash and a star. */
  fun validate(types: Array<String>?): List<String> {
    val values = types?.toList() ?: return emptyList()
    for (type in values) {
      if (!MimeTypeToken.isMimeType(type, allowWildcardSubtype = true) || type.substringBefore('/').lowercase() !in topLevels || type.lowercase() in generic) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "\"$type\" is not a supported MIME filter such as image/png or image/*")
      }
    }
    return values.map { it.lowercase() }.distinct()
  }

  fun requireMatch(reported: String?, filters: List<String>) {
    if (filters.isEmpty()) return
    val mime = reported?.lowercase()
    if (mime == null || !MimeTypeToken.isMimeType(mime) || mime in generic ||
      filters.none { it == mime || (it.endsWith("/*") && it.substringBefore('/') == mime.substringBefore('/')) }
    ) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The selected file does not have a known, specific MIME type matching the requested filters")
    }
  }
}
