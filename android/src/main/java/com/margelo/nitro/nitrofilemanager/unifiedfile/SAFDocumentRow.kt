package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.net.Uri
import android.provider.DocumentsContract.Document
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileSystemMimeType

internal data class SAFDocumentRow(
  val uri: Uri,
  val name: String,
  val mimeType: String?,
  val size: Long?,
  val modified: Double?,
) {
  val isDirectory: Boolean get() = mimeType == Document.MIME_TYPE_DIR

  val kind: EntryKind get() = if (isDirectory) EntryKind.DIRECTORY else EntryKind.FILE

  /** [fallbackName] is also the snapshot's name, so an entry that knows its own name keeps it. */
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
