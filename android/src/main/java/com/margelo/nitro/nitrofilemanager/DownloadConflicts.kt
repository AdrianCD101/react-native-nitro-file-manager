package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

/** What already occupies a download's destination. */
internal object DownloadConflicts {
  /** `notFound` when the folder that would hold [destination] is missing. A bare picked document has no folder. */
  fun checkFolder(destination: UnifiedFile) {
    val folderUri = destination.parentUri ?: return
    UnifiedFileResolver.resolve(folderUri, isDirectory = true).directoryMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The destination folder does not exist")
  }

  /** `isADirectory` for a folder in the way, `alreadyExists` for a file without [overwrite]. */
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
