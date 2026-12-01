package com.margelo.nitro.nitrofilemanager

import android.os.Environment

/** Returns an available public directory URI when shared storage is mounted. */
@Suppress("DEPRECATION")
internal fun publicDirectoryUri(type: String): String? {
  val state = Environment.getExternalStorageState()
  if (state != Environment.MEDIA_MOUNTED && state != Environment.MEDIA_MOUNTED_READ_ONLY) {
    return null
  }
  // Exposing the location does not create it or grant scoped-storage write access.
  val directory = Environment.getExternalStoragePublicDirectory(type) ?: return null
  return FileUri.fromPath(directory.absolutePath, isDirectory = true).uri
}
