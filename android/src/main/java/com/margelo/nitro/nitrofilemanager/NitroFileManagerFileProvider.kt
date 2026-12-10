package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import androidx.core.content.FileProvider
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import java.io.File

/**
 * A subclass, so the manifest entry never collides with an app's or another library's provider.
 * Paths cover the app's files and caches; external ones on the primary volume only (ADR-0039).
 */
class NitroFileManagerFileProvider : FileProvider() {
  companion object {
    /** @throws FileSystemException `INVALID_ARGUMENT` for a file outside those directories. */
    fun uriFor(file: JavaFile): String {
      val context = ApplicationContext.application()
      val authority = "${context.packageName}.nitrofilemanager.fileprovider"
      val uri: Uri = try {
        getUriForFile(context, authority, File(file.location.path))
      } catch (error: IllegalArgumentException) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, error.message ?: "The file cannot be shared")
      }
      return uri.toString()
    }
  }
}
