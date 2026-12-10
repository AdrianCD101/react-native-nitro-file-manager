package com.margelo.nitro.nitrofilemanager

/** Publish names are portable single components, bounded before any destination write. */
internal object PublishName {
  /**
   * UTF-8 bytes, on both platforms. MediaStore's 20-byte `.pending-<expiry>-` prefix plus a ` (1)`
   * for a same-name pending publish must fit the 255-byte component limit.
   */
  const val NAME_BYTE_LIMIT = 231

  /** One path component, in UTF-8 bytes. */
  const val FOLDER_BYTE_LIMIT = 255

  fun validateName(name: String) = validateComponent(name, "Publish name", NAME_BYTE_LIMIT)

  fun validateFolder(folder: String) = validateComponent(folder, "Publish folder", FOLDER_BYTE_LIMIT)

  /** No separator of either platform, no dot segment, no control character. */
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
