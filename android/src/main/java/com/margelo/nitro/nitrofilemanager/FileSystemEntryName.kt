package com.margelo.nitro.nitrofilemanager

object FileSystemEntryName {
  /** Accept exactly one path component: no separators, dot segments, or control characters. */
  fun validate(name: String) {
    if (name.isEmpty() || name == "." || name == "..") {
      throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "Entry name must be a single non-dot path component")
    }
    if (name.contains('/') || name.any { it.code < 32 || it.code == 127 }) {
      throw FileSystemException(
        FileSystemErrorCode.INVALID_PATH,
        "Entry name must not contain separators or control characters",
      )
    }
  }
}
