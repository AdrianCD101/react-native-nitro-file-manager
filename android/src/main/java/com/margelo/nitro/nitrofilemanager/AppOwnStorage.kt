package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.io.File

internal object AppOwnStorage {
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
