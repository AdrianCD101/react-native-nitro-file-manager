package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

/** Why a copy or move would land on its own source. Each rejects `invalidArgument`. */
internal enum class RelocationHazard(private val detail: String) {
  SAME_ENTRY("Source and destination are the same entry"),
  DESTINATION_INSIDE_SOURCE("Destination is inside the source directory"),
  DESTINATION_CONTAINS_SOURCE("Destination contains the source");

  fun reject(): Nothing = throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, detail)
}
