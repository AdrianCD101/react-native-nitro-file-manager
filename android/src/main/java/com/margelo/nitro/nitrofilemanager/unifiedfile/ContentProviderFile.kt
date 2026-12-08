package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.content.ContentResolver
import android.content.res.AssetFileDescriptor
import android.database.Cursor
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.system.Os
import android.system.OsConstants
import android.system.StructStat
import com.margelo.nitro.nitrofilemanager.ApplicationContext
import com.margelo.nitro.nitrofilemanager.ContentUri
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.FileSystemMimeType
import com.margelo.nitro.nitrofilemanager.PickerSourceOpen
import java.io.FileNotFoundException
import java.io.IOException
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.channels.Channels

/**
 * The `content://` backend: a single document served by another app's or this
 * app's `ContentProvider` through `ContentResolver`. A generic provider exposes no
 * directory structure, so a document has no parent, no children, and no sibling
 * names; `Directory` objects for this scheme are rejected by the resolver. The
 * provider decides what is readable, writable, and deletable, and its refusals
 * (`SecurityException`, `UnsupportedOperationException`, and a write mode refused
 * with `FileNotFoundException` on a document that still exists) surface as
 * `permissionDenied`. Documents are never created here: providers create them
 * through their own APIs, so a missing document is `notFound` for every write.
 *
 * Identity comes from the provider when it answers (`OpenableColumns.DISPLAY_NAME`,
 * `ContentResolver.getType`) and from the URI's last segment or the display name's
 * extension otherwise. Size prefers `OpenableColumns.SIZE`, then the served
 * descriptor's declared length, then `st_size` of a regular file; a streamed
 * document has no size, since metadata is read synchronously and must never
 * consume the payload. The modification time is
 * `DocumentsContract.Document.COLUMN_LAST_MODIFIED` when the provider reports it,
 * else the served file's `st_mtime` when the descriptor is a regular file; there
 * is never a creation time. Replacement writes open the document with `wt` so
 * providers that ignore truncation on `w` still replace the contents.
 */
class ContentProviderFile(val location: ContentUri) : UnifiedFile {
  private val resolver: ContentResolver
    get() = ApplicationContext.application().contentResolver

  /** Provider display name; cached because the property is read on the JS thread and the answer is a cross-process query. */
  private val displayName: String? by lazy { queryString(OpenableColumns.DISPLAY_NAME) }

  private val providerType: String? by lazy { provider("Read document type") { resolver.getType(location.value) } }

  override val uri: String get() = location.uri
  override val basename: String get() = displayName ?: location.lastSegment ?: ""
  override val parentUri: String? get() = null
  override val mimeType: String? get() = providerType ?: FileSystemMimeType.fromName(basename)

  override fun fileMetadata(): EntryMetadata? = fileMetadata(null)

  override fun fileMetadata(control: FileReadControl?): EntryMetadata? {
    control?.beforeRead?.invoke()
    val descriptor = openReadOrNull(control) ?: return null
    return provider("Read document metadata") {
      descriptor.use { served ->
        val stat = regularFileStat(served)
        val size = sizeOf(served, stat)
        val modified = queryLong(DocumentsContract.Document.COLUMN_LAST_MODIFIED)?.toDouble()
          ?: stat?.let { value -> value.st_mtime * 1000.0 }
        EntryMetadata(size = size, modificationTime = modified)
      }
    }
  }

  override fun directoryMetadata(): EntryMetadata? = throw notADirectory()

  override fun existingKind(): EntryKind {
    fileMetadata() ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Resolve entry: no document at this URI")
    return EntryKind.FILE
  }

  override fun child(name: String, isDirectory: Boolean): UnifiedFile =
    throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "A content:// document has no children")

  override fun sibling(name: String, isDirectory: Boolean): UnifiedFile =
    throw FileSystemException(
      FileSystemErrorCode.PERMISSION_DENIED,
      "A content:// document has no sibling names; providers rename documents through their own APIs",
    )

  /** [intermediates] is meaningless for a provider and ignored. */
  override fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String?) {
    if (!overwrite) {
      if (fileMetadata() != null) {
        throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Create file: the document already exists")
      }
      throw missing("Create file")
    }
    provider("Truncate document") { openOutput(append = false).use {} }
  }

  override fun readFully(): ByteBuffer {
    val bytes = provider("Read document") {
      openRead().use { descriptor -> descriptor.createInputStream().use { stream -> stream.readBytes() } }
    }
    return ByteBuffer.allocateDirect(bytes.size).put(bytes).apply { flip() }
  }

  override fun forEachChunk(control: FileReadControl?, action: (ByteBuffer) -> Unit) {
    provider("Read document") {
      openRead(control).use { descriptor ->
        control?.onOpen?.invoke(sizeOf(descriptor, regularFileStat(descriptor)))
        descriptor.createInputStream().use { stream -> FileReadChunks.stream(stream, control, action) }
      }
    }
  }

  override fun write(chunks: List<ByteBuffer>, append: Boolean) {
    writeChunks(append) { write -> chunks.forEach(write) }
  }

  override fun writeFrom(source: UnifiedFile, control: FileCopyControl?) {
    writeChunks(append = false) { write ->
      source.forEachChunk(control?.readControl) { chunk -> control.writeCounted(chunk, write) }
    }
  }

  private fun writeChunks(append: Boolean, produce: ((ByteBuffer) -> Unit) -> Unit) {
    provider("Write document") {
      openOutput(append).use { stream ->
        val channel = Channels.newChannel(stream)
        produce { bytes ->
          while (bytes.hasRemaining()) {
            val count = channel.write(bytes)
            if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Write document: write made no progress")
          }
        }
      }
    }
  }

  override fun removeFile(idempotent: Boolean) {
    if (DocumentsContract.isDocumentUri(ApplicationContext.application(), location.value)) {
      // A DocumentsProvider refuses ContentResolver.delete; documents are removed through the contract call.
      if (idempotent && fileMetadata() == null) return
      val deleted = provider("Delete document") { DocumentsContract.deleteDocument(resolver, location.value) }
      if (!deleted && !idempotent) throw missing("Delete document")
      return
    }
    val deleted = provider("Delete document") { resolver.delete(location.value, null, null) }
    if (deleted == 0 && !idempotent) throw missing("Delete document")
  }

  override fun createDirectory(intermediates: Boolean): Unit = throw notADirectory()

  override fun list(): List<ChildEntry> = throw notADirectory()

  override fun listInfo(): List<EntryInfo> = throw notADirectory()

  override fun removeDirectory(idempotent: Boolean): Unit = throw notADirectory()

  override fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl?) {
    UnifiedFileCopy.copy(this, destination, isDirectory, overwrite, control)
  }

  /** Copy then delete: a provider that refuses the delete leaves the copy in place and fails with its refusal. */
  override fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl) {
    control.copy()
    removeFile(idempotent = false)
  }

  /**
   * `write` and `readwrite` both open `rw`: the only nontruncating write mode a
   * provider understands, since `w` truncates under `ParcelFileDescriptor.parseMode`.
   * `truncate` uses explicit `wt` after checking that the document exists.
   * The handle enforces the requested direction.
   */
  override fun openHandle(mode: FileOpenMode): FileHandleBackend {
    if (mode == FileOpenMode.TRUNCATE && !documentExists()) throw missing("Open document")
    val providerMode = when (mode) {
      FileOpenMode.READ -> "r"
      FileOpenMode.WRITE, FileOpenMode.READWRITE -> "rw"
      FileOpenMode.APPEND -> "wa"
      FileOpenMode.TRUNCATE -> "wt"
    }
    return ContentHandle.open(openDescriptor(providerMode), mode)
  }

  override fun openSequentialRead(): FileHandleBackend = ContentHandle.openSequential(openDescriptor("r"))

  private fun openDescriptor(providerMode: String): ParcelFileDescriptor =
    openMode("Open document", providerMode) { resolver.openFileDescriptor(location.value, providerMode) }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document: the provider returned no descriptor")

  // Provider access

  /** Open for reading; null when the provider reports no document. Refusals still throw. */
  private fun openReadOrNull(control: FileReadControl? = null): AssetFileDescriptor? = try {
    openRead(control)
  } catch (error: FileSystemException) {
    if (error.code == FileSystemErrorCode.NOT_FOUND) null else throw error
  }

  private fun openRead(control: FileReadControl? = null): AssetFileDescriptor =
    provider("Open document") { PickerSourceOpen.open(location.value, resolver, control?.cancellationSignal) }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document: the provider returned no descriptor")

  private fun openOutput(append: Boolean): OutputStream {
    val mode = if (append) "wa" else "wt"
    return openMode("Open document for writing", mode) { resolver.openOutputStream(location.value, mode) }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document for writing: the provider returned no stream")
  }

  /**
   * Open in [mode] with the shared refusal mapping. A write mode refused with
   * `FileNotFoundException` on a document that still exists is `permissionDenied`
   * ([ContentProviderErrors.mapWriteOpen]); a read open keeps the plain mapping.
   */
  private inline fun <T> openMode(operation: String, mode: String, call: () -> T): T {
    if (mode == "r") return provider(operation, call)
    return ContentProviderErrors.mapWriteOpen(operation, mode, { documentExists() }, call)
  }

  /**
   * Whether the provider still has this document, asked without opening it for writing:
   * the provider's own row when it answers a query (Drive does, without downloading),
   * else a read open that is closed straight away.
   */
  private fun documentExists(): Boolean {
    val cursor = try {
      resolver.query(location.value, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
    } catch (_: RuntimeException) {
      null
    }
    if (cursor != null) return cursor.use { it.moveToFirst() }
    return openReadOrNull()?.use { true } ?: false
  }

  private fun queryString(column: String): String? = queryColumn(column) { cursor, index -> cursor.getString(index) }

  private fun queryLong(column: String): Long? = queryColumn(column) { cursor, index -> cursor.getLong(index) }

  /** One column of the document's row, or null when the provider does not answer, has no row, or leaves the column null. */
  private fun <T> queryColumn(column: String, read: (Cursor, Int) -> T): T? {
    val cursor = try {
      resolver.query(location.value, arrayOf(column), null, null, null)
    } catch (_: RuntimeException) {
      return null
    } ?: return null
    cursor.use {
      if (!it.moveToFirst()) return null
      val index = it.getColumnIndex(column)
      if (index < 0 || it.isNull(index)) return null
      return read(it, index)
    }
  }

  /** `fstat` of the served descriptor when it is a whole regular file; null for pipes, sockets, and partial ranges. */
  /** The provider's size column, else the served descriptor's declared or regular-file length. */
  private fun sizeOf(served: AssetFileDescriptor, stat: StructStat?): Long? =
    queryLong(OpenableColumns.SIZE)
      ?: served.declaredLength.takeIf { length -> length != AssetFileDescriptor.UNKNOWN_LENGTH }
      ?: stat?.st_size

  private fun regularFileStat(descriptor: AssetFileDescriptor): StructStat? {
    if (descriptor.startOffset != 0L) return null
    val stat = runCatching { Os.fstat(descriptor.fileDescriptor) }.getOrNull() ?: return null
    return if (OsConstants.S_ISREG(stat.st_mode)) stat else null
  }

  private fun missing(operation: String) = FileSystemException(
    FileSystemErrorCode.NOT_FOUND,
    "$operation: no document at this URI; content:// providers create documents through their own APIs",
  )

  private fun notADirectory() =
    FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "A content:// URI addresses a single document, not a directory")

  /** Map the ways a provider or the resolver refuses onto the shared error codes. */
  private inline fun <T> provider(operation: String, call: () -> T): T = try {
    call()
  } catch (error: FileNotFoundException) {
    throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "$operation: ${error.message ?: "no such document"}", error)
  } catch (error: SecurityException) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "$operation: ${error.message ?: "the provider refused"}", error)
  } catch (error: UnsupportedOperationException) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "$operation: ${error.message ?: "the provider does not support this"}", error)
  } catch (error: IllegalArgumentException) {
    throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "$operation: ${error.message ?: "the provider rejected the URI"}", error)
  } catch (error: IOException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: ${error.message ?: "I/O error"}", error)
  }
}
