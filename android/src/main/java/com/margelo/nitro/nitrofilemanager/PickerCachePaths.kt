package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.File

/** Cleanup is restricted to private cache children and never follows a symlink. */
internal class PickerCachePaths {
  private val cache = cacheRoot()
  val staging = directory(File(cache, STAGING_DIRECTORY))
  val published = directory(File(cache, PUBLISHED_DIRECTORY))

  companion object {
    const val STAGING_DIRECTORY = "nfm-picker-staging-v2"
    const val PUBLISHED_DIRECTORY = "nfm-picker-imports-v2"
  }

  fun directory(file: File, exclusive: Boolean = false): File {
    requireSafe(file.parentFile ?: throw unsafe())
    try { Os.mkdir(file.path, 448) } catch (error: ErrnoException) {
      if (error.errno != OsConstants.EEXIST || exclusive) throw error
    }
    requireSafe(file)
    if (!OsConstants.S_ISDIR(Os.lstat(file.path).st_mode)) throw unsafe()
    return file
  }

  fun requireSafe(file: File) {
    if (!OsConstants.S_ISDIR(Os.lstat(cache.path).st_mode)) throw unsafe()
    val absolute = file.absoluteFile
    if (absolute != cache && !absolute.path.startsWith(cache.path + "/")) throw unsafe()
    if (absolute.canonicalFile != absolute) throw unsafe()
    var current = absolute
    while (current != cache) {
      try {
        if (OsConstants.S_ISLNK(Os.lstat(current.path).st_mode)) throw unsafe()
      } catch (error: ErrnoException) {
        if (error.errno != OsConstants.ENOENT) throw error
      }
      current = current.parentFile ?: throw unsafe()
    }
  }

  fun cleanup(request: File) {
    if (request.parentFile != staging) throw unsafe()
    requireSafe(staging)
    PickerStagingCleanup.remove(cache, staging.name, request.name)
  }

  fun cleanupQuietly(request: File) {
    try { cleanup(request) } catch (error: Throwable) {
      Log.w("NitroFileManager", "Abandoned picker staging will be retried", error)
    }
  }

  private fun cacheRoot(): File {
    val path = ApplicationContext.application().cacheDir
    if (!OsConstants.S_ISDIR(Os.lstat(path.path).st_mode)) throw unsafe()
    return path.canonicalFile
  }

  private fun unsafe() = FileSystemException(FileSystemErrorCode.INVALID_PATH, "Picker cache paths must stay inside the private cache without symlinks")
}
