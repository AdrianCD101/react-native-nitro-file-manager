package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

internal object DownloadConflicts {
  /** A bare picked document has no folder, so it passes. */
  fun checkFolder(destination: UnifiedFile) {
    val folderUri = destination.parentUri ?: return
    UnifiedFileResolver.resolve(folderUri, isDirectory = true).directoryMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The destination folder does not exist")
  }

  fun check(destination: UnifiedFile, overwrite: Boolean) {
    val existing = try {
      destination.fileMetadata()
    } catch (error: FileSystemException) {
      if (error.code != FileSystemErrorCode.IS_A_DIRECTORY && error.code != FileSystemErrorCode.NOT_A_DIRECTORY) throw error
      throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "A folder occupies the download destination", error)
    }
    if (existing != null && !overwrite) {
      throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "The download destination already exists")
    }
  }
}
