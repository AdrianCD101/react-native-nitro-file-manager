package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.IOException
import java.util.UUID

/** Test-only reads and writes of the share cache in the exact on-disk format
 * [SharingStore] uses. Worker-only: every member performs file IO. */
internal object SharingStoreInspector {
  const val SEEDED_NAME = "seeded.txt"
  const val SEEDED_TEXT = "seeded share batch\n"
  private const val SEEDED_MIME = "text/plain"

  fun list(): List<ShareBatchRecord> {
    val root = SharingStore.root()
    val entries = root.listFiles() ?: throw IOException("Could not list share cache")
    return entries.filter { it.name.matches(SharingStore.BATCH_ID) }.sortedBy { it.name }.mapNotNull { record(it) }
  }

  /** Null when the batch vanished between listing and inspection. */
  private fun record(batch: File): ShareBatchRecord? {
    val info = try { Os.lstat(batch.path) } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) return null
      throw error
    }
    if (!OsConstants.S_ISDIR(info.st_mode)) throw IOException("Invalid share-cache entry")
    var state = ShareBatchState.UNRECORDED
    var expiresAt: Double? = null
    when (val raw = SharingStore.readRecord(batch)) {
      null -> Unit
      "preparing" -> state = ShareBatchState.PREPARING
      "armed" -> state = ShareBatchState.ARMED
      else -> {
        state = ShareBatchState.PRESENTED
        expiresAt = (raw.toLongOrNull() ?: throw IOException("Invalid share-cache retention record")).toDouble()
      }
    }
    // A missing record and a batch removed between listing and this read both read null above.
    val items = batch.list()?.count { it.toIntOrNull() != null } ?: return null
    return ShareBatchRecord(batch.name, FileUri.fromPath(batch.path, isDirectory = true).uri, state, expiresAt,
      SharingCachePins.contains(batch.path), items.toDouble(), batch.lastModified().toDouble())
  }

  fun seed(state: ShareBatchState, expiresAt: Double?): String {
    val record = when {
      state == ShareBatchState.PRESENTED -> {
        if (expiresAt == null || !expiresAt.isFinite()) {
          throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A presented batch needs a finite expiresAt")
        }
        expiresAt.toLong().toString()
      }
      expiresAt != null -> throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Only a presented batch takes expiresAt")
      state == ShareBatchState.PREPARING -> "preparing"
      state == ShareBatchState.ARMED -> "armed"
      else -> null
    }
    val batch = File(SharingStore.root(), UUID.randomUUID().toString())
    val item = File(batch, "0")
    if (!item.mkdirs()) throw IOException("Could not create seeded share batch")
    File(item, SEEDED_NAME).writeText(SEEDED_TEXT, Charsets.UTF_8)
    SharingStore.write(File(batch, ".mime-0"), SEEDED_MIME)
    if (record != null) SharingStore.write(File(batch, SharingStore.MARKER), record)
    return batch.name
  }

  fun sweep(now: Double) {
    if (!now.isFinite()) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "now must be finite")
    SharingStore.sweep(SharingStore.root(), now.toLong()) {}
  }
}
