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
 * A generic content provider for the `content://` harness suite. It serves the
 * files directly inside `cacheDir/harness-content/` as single-segment documents
 * (`content://com.nitrofilemanagerexample.harness/<name>`), so tests create
 * fixtures through `file://` and read them back through `content://`.
 *
 * It behaves like a strict `FileProvider`: it never creates documents, so a write
 * mode on a missing name is `FileNotFoundException`. Names starting with
 * `readonly-` refuse write modes with `SecurityException` and deletion with
 * `UnsupportedOperationException`, which is how real providers refuse. Names ending
 * in `.harness` report `application/x-harness`, a type no extension map produces,
 * so the provider's type is distinguishable from the extension fallback.
 *
 * Two prefixes imitate providers that stream rather than serve files. `pipe-`
 * names report no size and serve their bytes through a pipe, the way mail and
 * cloud providers serve attachments, so the backend cannot stat or seek them.
 * `badtype-` names crash the type query, which real providers do when their
 * database is unavailable. `failstream-` names serve a short valid prefix
 * through a pipe and then close it with `closeWithError`, simulating a
 * remote/cloud source whose connection drops mid-copy (AG-6 Gallery QA).
 *
 * `unsupportedmode-` names refuse the `append` and `readwrite` modes (`wa`, `rw`) by
 * throwing `FileNotFoundException("Unsupported mode: <mode>")` before looking at the
 * document, exactly as Google Drive's provider does (T-63): the exception type says
 * "missing" although the document exists and stays readable.
 *
 * `ignoredmode-` names serve a read-only descriptor whatever mode is asked for, as a
 * provider that ignores the mode does. The open succeeds, and the kernel refuses each
 * later change through the descriptor.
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

  /** Serve the file's bytes through a pipe: the read end is neither a regular file nor seekable. */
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

  /**
   * Serve only the file's first [FAIL_STREAM_PREFIX_BYTES] bytes, then close the pipe with an
   * error. A reader that has already started copying (e.g. MediaStoreInsert's forEachChunk)
   * receives a partial prefix and then an IOException on its next read, simulating a remote
   * source whose connection drops mid-copy — never a full, valid stream. AG-6 QA only.
   *
   * Uses [ParcelFileDescriptor.createReliablePipe] rather than [ParcelFileDescriptor.createPipe]:
   * a plain pipe's `closeWithError` is not delivered to the reader (it looks like a normal EOF,
   * which silently "succeeds" a short read instead of failing it) — only a reliable pipe carries
   * the error across the side-channel `closeWithError` relies on.
   */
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

  /** The backing file for a single-segment document name; anything else is not a document. */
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
