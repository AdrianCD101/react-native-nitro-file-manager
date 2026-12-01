package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import com.margelo.nitro.nitrofilemanager.ApplicationContext
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

/**
 * Provider queries for a granted tree. A child listing reads all metadata from one cursor.
 *
 * A document reads as missing only when the provider answers as real providers do for a document
 * that is gone: no cursor (`DocumentsProvider`'s answer to `FileNotFoundException`), a cursor with
 * no row, or `IllegalArgumentException` (`ExternalStorageProvider`'s descendant check throws it for
 * a missing document). Any other failed answer is a failure, never a missing document (ADR 0035).
 */
internal class SAFDocumentQuery(private val tree: Uri) {
  private val resolver get() = ApplicationContext.application().contentResolver

  /**
   * One document row, or null when the document is missing. `SecurityException` and
   * `UnsupportedOperationException` throw `permissionDenied`, and any other exception throws
   * `ioError`. The shared provider mapping is not used: it maps `IllegalArgumentException` to
   * `invalidPath`.
   */
  fun row(document: Uri): SAFDocumentRow? {
    val cursor = queryDocument(document, COLUMNS) ?: return null
    cursor.use {
      if (!it.moveToFirst()) return null
      return readRow(it, document, "")
    }
  }

  /**
   * Immediate rows, skipping rows without document IDs just as list() has always done. A failed
   * query throws through the shared provider mapping, and no cursor throws `ioError`. A cursor with
   * `EXTRA_LOADING` set throws `ioError` too: the provider is still loading the folder, so its rows
   * are not all of it. Nothing waits for the provider; the app calls again.
   */
  fun children(document: Uri, control: FileReadControl? = null): List<SAFDocumentRow> {
    control?.beforeRead?.invoke()
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(document))
    val cursor = ContentProviderErrors.map("List directory") { resolver.query(children, COLUMNS, null, null, null, control?.cancellationSignal) }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "List directory: the provider returned no rows")
    cursor.use {
      if (it.extras.getBoolean(DocumentsContract.EXTRA_LOADING, false)) {
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "List directory: the provider is still loading this folder; call again")
      }
      val result = ArrayList<SAFDocumentRow>(it.count)
      while (it.moveToNext()) {
        control?.beforeRead?.invoke()
        val id = stringOrNull(it, Document.COLUMN_DOCUMENT_ID)
        if (id != null) result.add(readRow(it, DocumentsContract.buildDocumentUriUsingTree(tree, id), id))
        control?.afterEntry?.invoke()
      }
      return result
    }
  }

  /** Missing flags do not promise that a destructive replacement can be completed. */
  fun flags(document: Uri): Int {
    val cursor = ContentProviderErrors.map("Read document capabilities") {
      resolver.query(document, arrayOf(Document.COLUMN_FLAGS), null, null, null)
    } ?: return 0
    cursor.use {
      if (!it.moveToFirst()) return 0
      val column = it.getColumnIndex(Document.COLUMN_FLAGS)
      if (column < 0 || it.isNull(column)) return 0
      return it.getInt(column)
    }
  }

  /**
   * The display name the provider gives [document], for a check that it kept a requested name.
   * Null when the provider gives no name: the document reads as missing by [row]'s rule, or its row
   * has no name. Any other failed answer throws with [row]'s codes.
   */
  fun displayName(document: Uri): String? = readColumn(document, Document.COLUMN_DISPLAY_NAME)

  /**
   * A best-effort property for getters, which must not throw: every failed answer reads as no
   * value, refusals included, as do a missing document and an empty column. A check that must tell
   * a failure from no value uses [row] or [displayName].
   */
  fun string(document: Uri, column: String): String? {
    try {
      return readColumn(document, column)
    } catch (_: FileSystemException) {
      return null
    }
  }

  /** One column of [document]'s row by [row]'s rule: null when the document is missing or the column is empty. */
  private fun readColumn(document: Uri, column: String): String? {
    val cursor = queryDocument(document, arrayOf(column)) ?: return null
    cursor.use { return if (it.moveToFirst()) stringOrNull(it, column) else null }
  }

  /** A query of one document by [row]'s rule: null for the answers a missing document gets, a throw for any other failure. */
  private fun queryDocument(document: Uri, columns: Array<String>): Cursor? {
    try {
      return resolver.query(document, columns, null, null, null)
    } catch (_: IllegalArgumentException) {
      return null
    } catch (error: SecurityException) {
      throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Read document metadata: the provider refused", error)
    } catch (error: UnsupportedOperationException) {
      throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Read document metadata: the provider does not support this", error)
    } catch (error: Exception) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Read document metadata: ${error.message ?: "the provider failed"}", error)
    }
  }

  private fun readRow(cursor: Cursor, uri: Uri, fallbackName: String): SAFDocumentRow = SAFDocumentRow(
    uri = uri,
    name = stringOrNull(cursor, Document.COLUMN_DISPLAY_NAME) ?: fallbackName,
    mimeType = stringOrNull(cursor, Document.COLUMN_MIME_TYPE),
    size = longOrNull(cursor, Document.COLUMN_SIZE),
    modified = longOrNull(cursor, Document.COLUMN_LAST_MODIFIED)?.toDouble(),
  )

  private fun stringOrNull(cursor: Cursor, column: String): String? {
    val index = cursor.getColumnIndex(column)
    return if (index < 0 || cursor.isNull(index)) null else cursor.getString(index)
  }

  private fun longOrNull(cursor: Cursor, column: String): Long? {
    val index = cursor.getColumnIndex(column)
    return if (index < 0 || cursor.isNull(index)) null else cursor.getLong(index)
  }

  private companion object {
    val COLUMNS = arrayOf(
      Document.COLUMN_DOCUMENT_ID,
      Document.COLUMN_DISPLAY_NAME,
      Document.COLUMN_MIME_TYPE,
      Document.COLUMN_SIZE,
      Document.COLUMN_LAST_MODIFIED,
    )
  }
}
