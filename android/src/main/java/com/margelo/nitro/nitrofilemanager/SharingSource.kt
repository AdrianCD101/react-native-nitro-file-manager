package com.margelo.nitro.nitrofilemanager

import android.provider.DocumentsContract
import com.margelo.nitro.nitrofilemanager.unifiedfile.AssetFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.EntryKind
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** The backend is captured on the caller; all potentially blocking metadata is worker-owned. */
internal class SharingSource(val backend: UnifiedFile, index: Int) {
  val name: String
  val mime: String
  val size: Long?

  init {
    val candidate = backend.basename
    name = if (candidate.isBlank() || candidate == "." || candidate == ".." ||
      candidate.contains('/') || candidate.contains('\\') || candidate.any { it.isISOControl() } ||
      candidate.toByteArray(Charsets.UTF_8).size > 255) "shared-file-${index + 1}" else candidate
    val type = backend.mimeType
    if (type == DocumentsContract.Document.MIME_TYPE_DIR) {
      throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "A directory cannot be shared as a file")
    }
    mime = type?.takeIf { MimeTypeToken.isMimeType(it) }
      ?: "application/octet-stream"
    if (backend is AssetFile) {
      // Only probe the kind; bundled sources keep unknown byte totals and the copy
      // is the sole payload read.
      if (backend.existingKind() != EntryKind.FILE) throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Expected a file")
      size = null
    } else {
      val metadata = backend.fileMetadata()
        ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "A share source does not exist")
      size = metadata.size?.takeIf { it >= 0 }
    }
  }
}
