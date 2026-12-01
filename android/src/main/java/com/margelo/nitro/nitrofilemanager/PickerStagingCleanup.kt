package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File

/** The only recursive deletion path: parents stay pinned by open descriptors.
 * A symlink is unlinked as a leaf; it is never opened or traversed as a directory. */
internal object PickerStagingCleanup {
  fun remove(cache: File, stagingName: String, requestName: String) {
    FileSystemEntryName.validate(stagingName)
    FileSystemEntryName.validate(requestName)
    PickerDirectoryDescriptor(cache.path).use { root ->
      PickerDirectoryDescriptor(File(root.directory, stagingName).path).use { directory ->
        removeChild(File(directory.directory, requestName))
      }
    }
  }

  private fun removeChild(child: File) {
    val stat = try { Os.lstat(child.path) } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) return
      throw error
    }
    if (!OsConstants.S_ISDIR(stat.st_mode)) {
      Os.remove(child.path)
      return
    }
    PickerDirectoryDescriptor(child.path).use { pinned ->
      val children = pinned.directory.listFiles()
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not enumerate picker staging")
      var failure: Throwable? = null
      for (entry in children) {
        try { removeChild(entry) } catch (error: Throwable) {
          if (failure == null) failure = error else failure.addSuppressed(error)
        }
      }
      failure?.let { throw it }
    }
    // remove(3) removes an empty directory or the substituted leaf itself; it never
    // follows a symlink. The parent remains descriptor-anchored throughout.
    Os.remove(child.path)
  }
}
