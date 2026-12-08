package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.ParcelFileDescriptor
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.IOException

/** Close a descriptor a content provider served, reporting a failure as `ioError`. */
internal fun ParcelFileDescriptor.closeDocument() {
  try {
    close()
  } catch (error: IOException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Close document: ${error.message ?: "I/O error"}", error)
  }
}
