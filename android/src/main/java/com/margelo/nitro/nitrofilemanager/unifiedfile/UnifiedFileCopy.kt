package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

/** Every copy that crosses a backend boundary; `file://` to `file://` has its own path. */
internal object UnifiedFileCopy {
  fun copy(source: UnifiedFile, destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl? = null) {
    if (isDirectory) copyTree(source, destination, overwrite, control) else copyFile(source, destination, overwrite, control)
  }

  /** `fileMetadata` and `createFile` apply the kind and destination rules. */
  private fun copyFile(source: UnifiedFile, destination: UnifiedFile, overwrite: Boolean, control: FileCopyControl? = null) {
    control?.beforeStep()
    source.fileMetadata(control?.readControl)
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Source file does not exist")
    if (destination is JavaFile && control != null) {
      JavaFileCopySink.copy(source, destination, overwrite, control)
      return
    }
    destination.createFile(overwrite = overwrite, intermediates = false)
    control?.didCreate?.invoke()
    destination.writeFrom(source, control)
  }

  /** `directoryMetadata` on either side rejects a file with `notADirectory`. */
  private fun copyTree(source: UnifiedFile, destination: UnifiedFile, overwrite: Boolean, control: FileCopyControl? = null) {
    control?.beforeStep()
    source.directoryMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Source directory does not exist")
    if (destination.directoryMetadata() != null) {
      if (!overwrite) {
        throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Destination directory already exists")
      }
      destination.removeDirectory(idempotent = false)
    }
    destination.createDirectory(intermediates = false)
    control?.didCreate?.invoke()
    copyChildren(source, destination, control)
  }

  private fun copyChildren(from: UnifiedFile, to: UnifiedFile, control: FileCopyControl?) {
    for (child in from.list(control?.readControl)) {
      control?.beforeStep()
      val source = child.file
      val target = to.child(child.name, child.isDirectory)
      if (child.isDirectory) {
        target.createDirectory(intermediates = false)
        copyChildren(source, target, control)
      } else {
        copyFile(source, target, overwrite = false, control)
      }
    }
  }
}
