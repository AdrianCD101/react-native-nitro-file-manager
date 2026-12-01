package com.margelo.nitro.nitrofilemanager

import android.util.Log
import java.io.File
import java.security.MessageDigest

/**
 * One JSON file per background download whose outcome has not reached JS, in the app's no-backup
 * folder: the request headers a record holds stay out of Auto Backup, and a restored record would
 * name a transfer the new device never had. A record is replaced by one rename, so a reader never
 * sees half of it. Callers hold [BackgroundDownloads]' lock; nothing here runs on the JS or main
 * thread.
 */
internal object BackgroundDownloadStore {
  private const val FOLDER = "nitro-file-manager/background-downloads"
  private const val SUFFIX = ".json"

  private fun folder() = File(ApplicationContext.application().noBackupFilesDir, FOLDER)

  /** The app chooses the id, so the file is named by its digest, never by the id itself. */
  private fun file(id: String): File {
    val digest = MessageDigest.getInstance("SHA-256").digest(id.toByteArray(Charsets.UTF_8))
    return File(folder(), digest.joinToString("") { "%02x".format(it) } + SUFFIX)
  }

  fun load(id: String): StoredBackgroundDownload? = read(file(id))

  fun save(record: StoredBackgroundDownload) {
    val target = file(record.id)
    val folder = folder()
    if (!folder.isDirectory && !folder.mkdirs() && !folder.isDirectory) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot create the background download records folder")
    }
    val staged = File(folder, target.name + ".tmp")
    staged.writeText(record.toJson())
    if (!staged.renameTo(target)) {
      staged.delete()
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot store the background download record")
    }
  }

  fun delete(id: String) {
    file(id).delete()
  }

  /** Every readable record, ordered by id. */
  fun all(): List<StoredBackgroundDownload> {
    val files = folder().listFiles { file -> file.name.endsWith(SUFFIX) } ?: return emptyList()
    return files.mapNotNull(::read).sortedBy { it.id }
  }

  /** A record that cannot be read is skipped: nothing can attach to it, and a start may reuse its id. */
  private fun read(file: File): StoredBackgroundDownload? {
    if (!file.isFile) return null
    try {
      return StoredBackgroundDownload.fromJson(file.readText())
    } catch (error: Exception) {
      Log.w("NitroFileManager", "Unreadable background download record ${file.name}", error)
      return null
    }
  }
}
