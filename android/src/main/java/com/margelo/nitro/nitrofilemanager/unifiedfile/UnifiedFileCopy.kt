package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

/**
 * Copies between two different backends through the [UnifiedFile] interface
 * for metadata and source reads. Cancellable copies to a local file keep one
 * output descriptor in [JavaFileCopySink]; provider destinations keep one output
 * stream in [UnifiedFile.writeFrom] with the same chunk callbacks.
 * `file://` to `file://` copies use their own descriptor path; every pair that
 * crosses a backend boundary (`asset://` or `content://` on either side) comes here.
 */
internal object UnifiedFileCopy {
  /** Same contract as [UnifiedFile.copyTo]; the destination is already resolved. */
  fun copy(source: UnifiedFile, destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl? = null) {
    if (isDirectory) copyTree(source, destination, overwrite, control) else copyFile(source, destination, overwrite, control)
  }

  /** `fileMetadata` rejects a directory source with `isADirectory`; `createFile` applies the destination rules. */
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

  /** `directoryMetadata` on either side rejects a file with `notADirectory`; an existing tree is replaced only when [overwrite]. */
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
