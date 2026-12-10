package com.margelo.nitro.nitrofilemanager

import android.util.Log
import java.io.File
import java.security.MessageDigest

/**
 * No-backup storage: never cleared mid-upload, headers stay out of Auto Backup, and no restore
 * brings a record back without its snapshot. Callers hold [BackgroundUploads]' lock for records.
 */
internal object BackgroundUploadStore {
  private const val FOLDER = "nitro-file-manager/background-uploads"
  private const val SNAPSHOT_FOLDER = "nitro-file-manager/background-upload-snapshots"
  private const val SUFFIX = ".json"
  private const val SNAPSHOT_SUFFIX = ".body"
  private const val STAGING_SUFFIX = ".partial"

  private fun folder() = File(ApplicationContext.application().noBackupFilesDir, FOLDER)

  private fun snapshotFolder() = File(ApplicationContext.application().noBackupFilesDir, SNAPSHOT_FOLDER)

  /** The app chooses the id, so a record's file is named by its digest, never by the id itself. */
  private fun file(id: String): File {
    val digest = MessageDigest.getInstance("SHA-256").digest(id.toByteArray(Charsets.UTF_8))
    return File(folder(), digest.joinToString("") { "%02x".format(it) } + SUFFIX)
  }

  fun load(id: String): StoredBackgroundUpload? = read(file(id))

  fun save(record: StoredBackgroundUpload) {
    val target = file(record.id)
    val staged = File(requireFolder(folder()), target.name + ".tmp")
    staged.writeText(record.toJson())
    if (!staged.renameTo(target)) {
      staged.delete()
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot store the background upload record")
    }
  }

  fun delete(id: String) {
    file(id).delete()
  }

  fun all(): List<StoredBackgroundUpload> {
    val files = folder().listFiles { file -> file.name.endsWith(SUFFIX) } ?: return emptyList()
    return files.mapNotNull(::read).sortedBy { it.id }
  }

  fun snapshotFile(record: StoredBackgroundUpload) = File(snapshotFolder(), record.snapshotName + SNAPSHOT_SUFFIX)

  fun stagingFile(record: StoredBackgroundUpload) = File(requireFolder(snapshotFolder()), record.snapshotName + STAGING_SUFFIX)

  fun deleteSnapshot(record: StoredBackgroundUpload) {
    File(snapshotFolder(), record.snapshotName + SNAPSHOT_SUFFIX).delete()
    File(snapshotFolder(), record.snapshotName + STAGING_SUFFIX).delete()
  }

  /**
   * Orphans come from a process that died between deleting a record and its snapshot, or from an
   * unreadable record.
   */
  fun deleteOrphanSnapshots() {
    val named = all().map { it.snapshotName }.toSet()
    snapshotFolder().listFiles()?.forEach { file ->
      if (file.name.substringBefore('.') !in named) file.delete()
    }
  }

  fun snapshotCount(): Int = snapshotFolder().listFiles()?.size ?: 0

  fun deleteAllSnapshots() {
    snapshotFolder().listFiles()?.forEach { it.delete() }
  }

  private fun requireFolder(folder: File): File {
    if (!folder.isDirectory && !folder.mkdirs() && !folder.isDirectory) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot create the background upload folder")
    }
    return folder
  }

  /** Skipped when unreadable: nothing can attach to it, and a start may reuse its id. */
  private fun read(file: File): StoredBackgroundUpload? {
    if (!file.isFile) return null
    try {
      return StoredBackgroundUpload.fromJson(file.readText())
    } catch (error: Exception) {
      Log.w("NitroFileManager", "Unreadable background upload record ${file.name}", error)
      return null
    }
  }
}
