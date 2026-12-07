package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.io.File

/**
 * The app's own storage: its data directory, which holds the files, cache and no-backup
 * directories, and its files and cache directories on every external volume.
 */
internal object AppOwnStorage {
  /** Whether [file] is a `file://` entry inside the app's own storage, by resolved path. */
  fun contains(file: UnifiedFile): Boolean {
    val path = (file as? JavaFile)?.location?.path ?: return false
    val resolved = File(path).canonicalPath
    return roots().any { resolved == it || resolved.startsWith("$it/") }
  }

  private fun roots(): List<String> {
    val application = ApplicationContext.application()
    val external = application.getExternalFilesDirs(null) + application.externalCacheDirs
    return (listOf(File(application.applicationInfo.dataDir)) + external.filterNotNull()).map { it.canonicalPath }
  }
}
