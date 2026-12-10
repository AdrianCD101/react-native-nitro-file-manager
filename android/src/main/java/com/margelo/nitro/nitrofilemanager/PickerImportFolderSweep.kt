package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.File

/**
 * Removes empty published folders (ADR-0007) by rmdir only, each level pinned by an open
 * descriptor so a substituted path cannot redirect it; a racing sweep shows up as ENOENT.
 */
internal object PickerImportFolderSweep {
  private val requestName = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
  private val indexName = Regex("0|[1-9][0-9]*")
  private val keeps = setOf(OsConstants.ENOENT, OsConstants.ENOTEMPTY, OsConstants.EEXIST, OsConstants.ENOTDIR)

  /** Best effort: a failure is logged and retried by a later import, never thrown. */
  fun sweep(paths: PickerCachePaths) {
    try {
      paths.requireSafe(paths.published)
      PickerDirectoryDescriptor(paths.published.path).use { root ->
        val requests = root.directory.list() ?: return
        var failure: Throwable? = null
        for (request in requests) {
          if (!requestName.matches(request)) continue
          try { sweepRequest(root.directory, request) } catch (error: Throwable) {
            if (failure == null) failure = error else failure.addSuppressed(error)
          }
        }
        failure?.let { throw it }
      }
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Empty picker import folders will be retried", error)
    }
  }

  private fun sweepRequest(root: File, request: String) {
    val path = File(root, request).path
    val stat = try { Os.lstat(path) } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) return
      throw error
    }
    // A file, symlink or other kind under a request name is caller data. Checking first
    // also keeps a FIFO from blocking the open below.
    if (!OsConstants.S_ISDIR(stat.st_mode)) return
    val folder = try { PickerDirectoryDescriptor(path) } catch (error: ErrnoException) {
      // Removed by a racing sweep, or replaced by a symlink (O_NOFOLLOW): never traversed.
      if (error.errno == OsConstants.ENOENT || error.errno == OsConstants.ELOOP) return
      throw error
    } catch (_: FileSystemException) {
      return // Replaced by a non-directory: caller data.
    }
    folder.use { pinned ->
      val indices = pinned.directory.list()
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not enumerate a picker import folder")
      for (index in indices) {
        if (indexName.matches(index)) removeIfEmpty(File(pinned.directory, index))
      }
    }
    removeIfEmpty(File(root, request))
  }

  /**
   * android.system.Os has no rmdir, and remove(3) on "name/" can only rmdir: a file or symlink
   * fails ENOTDIR instead of being unlinked.
   */
  private fun removeIfEmpty(directory: File) {
    try { Os.remove(directory.path + "/") } catch (error: ErrnoException) {
      if (error.errno !in keeps) throw error
    }
  }
}
