package com.nitrofilemanagerexample

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import kotlin.concurrent.thread

/**
 * Serves the files in `cacheDir/harness-content/` as single-segment documents and, like a strict
 * `FileProvider`, never creates one. Name prefixes imitate real providers:
 *
 * - `readonly-`: write modes throw `SecurityException`, delete `UnsupportedOperationException`.
 * - `pipe-`: no size, bytes through a pipe, as mail and cloud providers serve attachments.
 * - `badtype-`: the type query throws, as when a provider's database is unavailable.
 * - `failstream-`: a short prefix through a pipe, then `closeWithError` (AG-6).
 * - `unsupportedmode-`: `wa` and `rw` throw `FileNotFoundException`, as Google Drive does (T-63).
 * - `ignoredmode-`: a read-only descriptor for any mode, so the kernel refuses each change.
 *
 * A `.harness` extension reports `application/x-harness`, which no extension map produces.
 */
class HarnessContentProvider : ContentProvider() {
  override fun onCreate(): Boolean = true

  override fun query(
    uri: Uri,
    projection: Array<String>?,
    selection: String?,
    selectionArgs: Array<String>?,
    sortOrder: String?,
  ): Cursor {
    val file = fileFor(uri)
    val columns = projection ?: COLUMNS
    val cursor = MatrixCursor(columns, 1)
    if (!file.isFile) return cursor
    val row = cursor.newRow()
    for (column in columns) {
      when (column) {
        OpenableColumns.DISPLAY_NAME -> row.add(file.name)
        OpenableColumns.SIZE -> row.add(
          if (file.name.startsWith(PIPE_PREFIX) || file.name.startsWith(FAIL_STREAM_PREFIX)) null else file.length()
        )
        DocumentsContract.Document.COLUMN_LAST_MODIFIED -> row.add(file.lastModified())
        else -> row.add(null)
      }
    }
    return cursor
  }

  override fun getType(uri: Uri): String? {
    if (fileFor(uri).name.startsWith(BAD_TYPE_PREFIX)) throw IllegalStateException("Type query failed: $uri")
    val extension = fileFor(uri).name.substringAfterLast('.', missingDelimiterValue = "")
    if (extension == PROVIDER_TYPE_EXTENSION) return PROVIDER_TYPE
    if (extension.isEmpty()) return null
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase())
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val file = fileFor(uri)
    if (mode == "wa" && file.name.startsWith("noappend-")) throw UnsupportedOperationException("Append is not supported")
    if (mode in UNSUPPORTED_MODES && file.name.startsWith(UNSUPPORTED_MODE_PREFIX)) throw FileNotFoundException("Unsupported mode: $mode")
    if (mode != "r" && file.name.startsWith(READ_ONLY_PREFIX)) {
      throw SecurityException("Document is read-only: $uri")
    }
    if (!file.isFile) throw FileNotFoundException("No document at $uri")
    if (file.name.startsWith(PIPE_PREFIX)) return pipeFor(file, mode)
    if (file.name.startsWith(FAIL_STREAM_PREFIX)) return failingPipeFor(file, mode)
    if (file.name.startsWith(IGNORED_MODE_PREFIX)) return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
  }

  private fun pipeFor(file: File, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw UnsupportedOperationException("Streamed documents are read-only: ${file.name}")
    val (readEnd, writeEnd) = ParcelFileDescriptor.createPipe()
    thread(name = "harness-pipe") {
      try {
        ParcelFileDescriptor.AutoCloseOutputStream(writeEnd).use { output -> file.inputStream().use { it.copyTo(output) } }
      } catch (_: IOException) {
        // The reader closed early; nothing to report.
      }
    }
    return readEnd
  }

  /** A plain pipe's `closeWithError` reads as a normal EOF; only a reliable pipe carries it. */
  private fun failingPipeFor(file: File, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw UnsupportedOperationException("Streamed documents are read-only: ${file.name}")
    val (readEnd, writeEnd) = ParcelFileDescriptor.createReliablePipe()
    thread(name = "harness-failstream") {
      val output = ParcelFileDescriptor.AutoCloseOutputStream(writeEnd)
      try {
        file.inputStream().use { input ->
          val buffer = ByteArray(FAIL_STREAM_PREFIX_BYTES)
          val read = input.read(buffer)
          if (read > 0) output.write(buffer, 0, read)
          output.flush()
        }
      } catch (_: IOException) {
        // Fall through to closeWithError regardless of where the prefix write failed.
      }
      try {
        writeEnd.closeWithError("Harness induced stream failure after a partial prefix: ${file.name}")
      } catch (_: IOException) {
        // The reader already closed its end; nothing to report.
      }
    }
    return readEnd
  }

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int {
    val file = fileFor(uri)
    if (file.name.startsWith(READ_ONLY_PREFIX)) {
      throw UnsupportedOperationException("Document cannot be deleted: $uri")
    }
    return if (file.isFile && file.delete()) 1 else 0
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri? {
    throw UnsupportedOperationException("Documents are created through the backing directory")
  }

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int {
    throw UnsupportedOperationException("Documents are updated through their descriptors")
  }

  private fun fileFor(uri: Uri): File {
    val name = uri.pathSegments.singleOrNull()
    if (name.isNullOrEmpty() || name == "." || name == ".." || name.contains('/')) {
      throw FileNotFoundException("Documents are single path segments: $uri")
    }
    val context = context ?: throw IllegalStateException("Provider is not attached to a context")
    return File(File(context.cacheDir, BACKING_DIRECTORY), name)
  }

  private companion object {
    const val BACKING_DIRECTORY = "harness-content"
    const val READ_ONLY_PREFIX = "readonly-"
    const val UNSUPPORTED_MODE_PREFIX = "unsupportedmode-"
    val UNSUPPORTED_MODES = setOf("wa", "rw")
    const val IGNORED_MODE_PREFIX = "ignoredmode-"
    const val PIPE_PREFIX = "pipe-"
    const val BAD_TYPE_PREFIX = "badtype-"
    const val FAIL_STREAM_PREFIX = "failstream-"
    const val FAIL_STREAM_PREFIX_BYTES = 16
    const val PROVIDER_TYPE_EXTENSION = "harness"
    const val PROVIDER_TYPE = "application/x-harness"
    val COLUMNS = arrayOf(
      OpenableColumns.DISPLAY_NAME,
      OpenableColumns.SIZE,
      DocumentsContract.Document.COLUMN_LAST_MODIFIED,
    )
  }
}
