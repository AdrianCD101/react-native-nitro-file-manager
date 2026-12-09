package com.margelo.nitro.nitrofilemanager

/** Publish names are portable single components, bounded before any destination write. */
internal object PublishName {
  /**
   * The longest published name, in UTF-8 bytes, on both platforms. Android keeps no more: MediaStore
   * writes a pending copy under a 20-byte `.pending-<expiry>-` prefix, and adds ` (1)` to that pending
   * name when a same-name publish is still pending, within the 255-byte component limit.
   */
  const val NAME_BYTE_LIMIT = 231

  /** The longest `folder`, in UTF-8 bytes: one path component. */
  const val FOLDER_BYTE_LIMIT = 255

  /** Accepts a published file name that both platforms keep exactly as given. */
  fun validateName(name: String) = validateComponent(name, "Publish name", NAME_BYTE_LIMIT)

  /** Accepts the single folder below Downloads that a copy is published into. */
  fun validateFolder(folder: String) = validateComponent(folder, "Publish folder", FOLDER_BYTE_LIMIT)

  /**
   * Accepts one portable path component of at most [byteLimit] UTF-8 bytes: no separator of either
   * platform, no dot segment, no control character. [role] names it in the error.
   */
  fun validateComponent(component: String, role: String, byteLimit: Int) {
    FileSystemEntryName.validate(component)
    if (component.contains('\\')) {
      throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "$role must contain no separators")
    }
    if (component.toByteArray(Charsets.UTF_8).size > byteLimit) {
      throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "$role must fit in $byteLimit UTF-8 bytes")
    }
  }
}
