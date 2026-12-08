package com.margelo.nitro.nitrofilemanager

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileNotFoundException

/** Only staged attachments are exposed. Works after process restart without RN:
 * the provider Context and persisted MIME records are sufficient to serve reads. */
@Keep
class SharingFileProvider : FileProvider() {
  /** Null for an attachment that is gone: `getType` answers null for a URI it cannot type. */
  override fun getType(uri: Uri): String? {
    try {
      val file = attachment(uri)
      val item = checkNotNull(file.parentFile)
      val batch = checkNotNull(item.parentFile)
      SharingCachePins.retain(batch.path)
      try {
        return File(batch, ".mime-${item.name}").readText(Charsets.UTF_8)
      } finally { SharingCachePins.release(batch.path) }
    } catch (_: FileNotFoundException) {
      return null
    }
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("Shared attachments are read-only")
    val file = attachment(uri)
    val batch = checkNotNull(file.parentFile?.parentFile)
    SharingCachePins.retain(batch.path)
    try {
      return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY, Handler(Looper.getMainLooper())) {
        SharingCachePins.release(batch.path)
      }
    } catch (error: Throwable) { SharingCachePins.release(batch.path); throw error }
  }

  private fun attachment(uri: Uri): File {
    val context = context ?: throw FileNotFoundException("The share provider is unavailable")
    val parts = uri.pathSegments
    if (uri.authority != authority(context) || parts.size != 4 || parts[0] != "sharing" ||
      !parts[1].matches(SharingStore.BATCH_ID) ||
      parts[2].toIntOrNull()?.let { it >= 0 } != true ||
      parts[3].isEmpty() || parts[3] == "." || parts[3] == ".." || parts[3].contains('/') || parts[3].contains('\\')) {
      throw FileNotFoundException("Invalid share attachment URI")
    }
    val root = File(context.cacheDir.canonicalFile, SharingStore.DIRECTORY)
    val file = File(File(File(root, parts[1]), parts[2]), parts[3])
    if (file.canonicalFile != file || !OsConstants.S_ISREG(fileMode(file))) {
      throw FileNotFoundException("The share attachment is not a regular file")
    }
    return file
  }

  /**
   * The attachment's mode. One that is gone, as after the 24-hour cleanup or a cache clear, is
   * `FileNotFoundException`: the one failure a provider may hand another app over Binder.
   */
  private fun fileMode(file: File): Int {
    try {
      return Os.lstat(file.path).st_mode
    } catch (error: ErrnoException) {
      throw FileNotFoundException("The share attachment is gone").apply { initCause(error) }
    }
  }

  companion object {
    fun authority(context: Context): String = "${context.packageName}.nitrofilemanager.sharing"
    fun uriFor(file: File): Uri {
      val context = ApplicationContext.application()
      return getUriForFile(context, authority(context), file)
    }
  }
}
