package com.margelo.nitro.nitrofilemanager

import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.io

/** Lets Harness reach a folder through an alias or an unopenable parent, without a general API. */
internal object CacheFixture {
  fun create(linkUri: String, targetUri: String) {
    val link = cachePath(linkUri)
    val target = cachePath(targetUri)
    io("Create cache symlink") { Os.symlink(target, link) }
  }

  fun setReadable(folderUri: String, readable: Boolean) {
    val folder = cachePath(folderUri)
    io("Change cache folder mode") { Os.chmod(folder, if (readable) OsConstants.S_IRWXU else OsConstants.S_IXUSR) }
  }

  private fun cachePath(uri: String): String {
    val path = FileUri.parse(uri).path
    val cache = ApplicationContext.application().cacheDir.absolutePath
    if (!path.startsWith("$cache/")) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Test fixtures must stay inside the cache directory")
    }
    return path
  }
}
