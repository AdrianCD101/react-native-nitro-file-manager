package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.net.Uri
import android.provider.DocumentsContract.Document
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileSystemMimeType

/** A provider cursor row, including identity and the metadata already supplied with it. */
internal data class SAFDocumentRow(
  val uri: Uri,
  val name: String,
  val mimeType: String?,
  val size: Long?,
  val modified: Double?,
) {
  val isDirectory: Boolean get() = mimeType == Document.MIME_TYPE_DIR

  val kind: EntryKind get() = if (isDirectory) EntryKind.DIRECTORY else EntryKind.FILE

  /**
   * File MIME follows the same provider-first, name-fallback rule as a live SAF file. [fallbackName]
   * is also the snapshot's name: the row's display name unless the entry already knows its own.
   */
  fun toEntryInfo(fallbackName: String = name): EntryInfo = EntryInfo(
    uri = uri.toString(),
    basename = fallbackName,
    exists = true,
    isDirectory = isDirectory,
    size = if (isDirectory) null else size?.toDouble(),
    type = if (isDirectory) null else mimeType ?: FileSystemMimeType.fromName(fallbackName),
    modificationTime = modified,
  )
}
