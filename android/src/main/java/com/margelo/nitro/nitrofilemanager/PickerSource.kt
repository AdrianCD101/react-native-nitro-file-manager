package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Source metadata is read before copying; no backend metadata/size-counting fallback is used. */
internal class PickerSource(val uri: Uri, val file: UnifiedFile, val filename: String, val mimeType: String?) {
  companion object {
    fun read(uri: Uri, file: UnifiedFile, resolver: ContentResolver, filters: List<String>): PickerSource {
      var type = resolver.getType(uri)
      var displayName: String? = null
      val document = PickerGrantIdentity.isTree(uri) || DocumentsContract.isDocumentUri(ApplicationContext.application(), uri)
      val columns = if (document) DOCUMENT_COLUMNS else arrayOf(OpenableColumns.DISPLAY_NAME)
      resolver.query(uri, columns, null, null, null)?.use { cursor ->
        if (!cursor.moveToFirst()) {
          if (document) throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The selected document no longer exists")
          return@use
        }
        displayName = string(cursor, OpenableColumns.DISPLAY_NAME)
        if (type == null) type = string(cursor, DocumentsContract.Document.COLUMN_MIME_TYPE)
        requireNotVirtual(cursor)
      }
      PickerMimeType.requireMatch(type, filters)
      if (type == DocumentsContract.Document.MIME_TYPE_DIR) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A directory cannot be selected as a file")
      }
      return PickerSource(uri, file, PickerFilename.safe(displayName), type)
    }

    /** Null when the column is absent or null in this row. */
    private fun string(cursor: Cursor, column: String): String? {
      val index = cursor.getColumnIndex(column)
      if (index < 0 || cursor.isNull(index)) return null
      return cursor.getString(index)
    }

    private fun requireNotVirtual(cursor: Cursor) {
      val index = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS)
      if (index < 0) return
      if (cursor.getInt(index) and DocumentsContract.Document.FLAG_VIRTUAL_DOCUMENT != 0) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Virtual documents are not supported by this picker")
      }
    }

    private val DOCUMENT_COLUMNS = arrayOf(OpenableColumns.DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_FLAGS)
  }
}
