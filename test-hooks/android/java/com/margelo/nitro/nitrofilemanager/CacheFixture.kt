package com.margelo.nitro.nitrofilemanager

import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.io

/**
 * Test-only links and folder modes inside the cache directory, so Harness can reach a folder
 * through an alias or through a parent that cannot be opened, without a general link or
 * permission API. Removing the folder that holds a link unlinks it without following it.
 */
internal object CacheFixture {
  /** Create a symlink at [linkUri] whose target is the path of [targetUri]. */
  fun create(linkUri: String, targetUri: String) {
    val link = cachePath(linkUri)
    val target = cachePath(targetUri)
    io("Create cache symlink") { Os.symlink(target, link) }
  }

  /** Make the folder at [folderUri] search-only (0o100) or readable again (0o700). */
  fun setReadable(folderUri: String, readable: Boolean) {
    val folder = cachePath(folderUri)
    io("Change cache folder mode") { Os.chmod(folder, if (readable) OsConstants.S_IRWXU else OsConstants.S_IXUSR) }
  }

  /** The decoded path of a `file://` URI that lies inside the cache directory. */
  private fun cachePath(uri: String): String {
    val path = FileUri.parse(uri).path
    val cache = ApplicationContext.application().cacheDir.absolutePath
    if (!path.startsWith("$cache/")) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Test fixtures must stay inside the cache directory")
    }
    return path
  }
}
