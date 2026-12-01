package com.margelo.nitro.nitrofilemanager

import java.io.File

/** Build a test-hook URI with the same canonical cache-root spelling as filesystem stores. */
internal fun canonicalTestCacheDirectoryUri(directoryName: String): String =
  FileSystemDispatcher.sync {
    val cacheRoot = ApplicationContext.application().cacheDir.canonicalFile
    FileUri.fromPath(File(cacheRoot, directoryName).path, isDirectory = true).uri
  }
