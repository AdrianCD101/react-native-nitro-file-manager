package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.content.ContentResolver
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import com.margelo.nitro.nitrofilemanager.ApplicationContext
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.FileSystemMimeType
import com.margelo.nitro.nitrofilemanager.PickerSourceOpen
import com.margelo.nitro.nitrofilemanager.appendingCleanupFailure
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.channels.Channels

/**
 * SAF names documents by ID, not by name, so a child that does not exist yet is deferred: it
 * finds its document by listing [parent], and [uri] is provisional until the provider answers.
 */
class SAFDocumentFile private constructor(
  private val tree: Uri,
  internal val parent: SAFDocumentFile?,
  /** Null when this object was created from a real document URI. */
  private val deferredName: String?,
  private val deferredIsDirectory: Boolean?,
  @Volatile private var resolvedDocument: Uri?,
  /** A listed display name is descriptive only; it must never be used to re-resolve an ID. */
  private val listedName: String? = null,
) : UnifiedFile {
  private val queries = SAFDocumentQuery(tree)

  /** Saves a kind query; null until a listing finds the child and after a create or delete. */
  @Volatile internal var listedKind: EntryKind? = null
    private set

  /** A path-shaped ID (`root/a/b`, `primary:a/b`) yields a parent chain; an opaque ID has none. */
  constructor(uri: Uri) : this(treeOf(uri), SAFDocumentLineage.of(treeOf(uri), documentUriOf(uri)))

  private constructor(tree: Uri, lineage: SAFDocumentLineage) : this(
    tree = tree,
    parent = lineage.parentDocument?.let { SAFDocumentFile(tree, SAFDocumentLineage.of(tree, it)) },
    deferredName = lineage.name,
    deferredIsDirectory = null,
    resolvedDocument = lineage.document,
  )

  private val resolver: ContentResolver
    get() = ApplicationContext.application().contentResolver

  // Identity

  override val uri: String
    get() = (documentOrNull() ?: provisionalUri()).toString()

  override val basename: String
    get() = deferredName ?: listedName ?: documentOrNull()?.let { queryString(it, Document.COLUMN_DISPLAY_NAME) } ?: ""

  override val parentUri: String?
    get() = parent?.uri

  override val mimeType: String?
    get() {
      val document = documentOrNull() ?: return FileSystemMimeType.fromName(basename)
      val reported = queryString(document, Document.COLUMN_MIME_TYPE)
      return if (reported == null || reported == Document.MIME_TYPE_DIR) FileSystemMimeType.fromName(basename) else reported
    }

  // Metadata

  override fun fileMetadata(): EntryMetadata? {
    val row = queryRow(documentOrNull() ?: return null) ?: return null
    if (row.isDirectory) throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "The document is a directory")
    return EntryMetadata(size = row.size, modificationTime = row.modified)
  }

  override fun directoryMetadata(): EntryMetadata? {
    val row = queryRow(documentOrNull() ?: return null) ?: return null
    if (!row.isDirectory) throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "The document is not a directory")
    return EntryMetadata(size = null, modificationTime = row.modified)
  }

  override fun info(isDirectory: Boolean): EntryInfo {
    val document = documentOrNull()
    val row = document?.let { queryRow(it) }
    if (row == null) {
      return EntryInfo(
        uri = (document ?: provisionalUri()).toString(),
        basename = deferredName ?: listedName ?: "",
        exists = false,
        isDirectory = isDirectory,
        size = null,
        type = if (isDirectory) null else FileSystemMimeType.fromName(deferredName ?: listedName ?: ""),
        modificationTime = null,
      )
    }
    if (row.isDirectory != isDirectory) {
      val code = if (isDirectory) FileSystemErrorCode.NOT_A_DIRECTORY else FileSystemErrorCode.IS_A_DIRECTORY
      throw FileSystemException(code, "Read document metadata: the document is the wrong kind")
    }
    return row.toEntryInfo(fallbackName = deferredName ?: listedName ?: row.name)
  }

  override fun existingKind(): EntryKind {
    val row = documentOrNull()?.let { queryRow(it) }
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Resolve entry: no document at this URI")
    return row.kind
  }

  // Navigation

  override fun child(name: String, isDirectory: Boolean): UnifiedFile =
    SAFDocumentFile(tree, parent = this, deferredName = name, deferredIsDirectory = isDirectory, resolvedDocument = null)

  override fun sibling(name: String, isDirectory: Boolean): UnifiedFile {
    val parent = this.parent
      ?: throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The root of a granted tree cannot be renamed")
    return parent.child(name, isDirectory)
  }

  // Creation and removal

  override fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String?) {
    if (mimeType == Document.MIME_TYPE_DIR) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "createFile requires a file MIME type; use createDirectory for directories")
    }
    val existing = documentOrNull()
    if (existing != null && queryRow(existing) != null) {
      if (!overwrite) throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Create file: the document already exists")
      fileMetadata()
      ContentProviderErrors.map("Truncate document") { openOutput(existing, append = false).use {} }
      return
    }
    createDocument(mimeType ?: FileSystemMimeType.fromName(basename) ?: DEFAULT_MIME_TYPE, intermediates)
  }

  override fun createDirectory(intermediates: Boolean) {
    val existing = documentOrNull()
    if (existing != null) {
      val row = queryRow(existing)
      if (row != null) {
        val code = if (row.isDirectory) FileSystemErrorCode.ALREADY_EXISTS else FileSystemErrorCode.NOT_A_DIRECTORY
        throw FileSystemException(code, "Create directory: a document already exists here")
      }
    }
    createDocument(Document.MIME_TYPE_DIR, intermediates)
  }

  private fun createDocument(mimeType: String, intermediates: Boolean) {
    val parent = this.parent
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Create document: the granted tree root is missing")
    val name = deferredName
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Create document: the document no longer exists and a document URI cannot recreate it")
    var parentDocument = parent.documentOrNull()
    if (parentDocument == null || parent.queryRow(parentDocument) == null) {
      if (!intermediates) throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Create document: the parent does not exist")
      parent.createDirectory(intermediates = true)
      parentDocument = parent.documentOrNull()
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Create document: the parent could not be created")
    }
    val created = ContentProviderErrors.map("Create document") {
      DocumentsContract.createDocument(resolver, parentDocument, mimeType, name)
    } ?: throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Create document: the provider refused")
    confirmCreatedName(created, name)
    resolvedDocument = created
    listedKind = null
  }

  /** Providers may alter the name to avoid a clash, so an unconfirmed one is deleted (ADR 0035). */
  private fun confirmCreatedName(created: Uri, name: String) {
    val failure = createdNameFailure(created, name) ?: return
    try {
      val deleted = ContentProviderErrors.map("Delete the new document") { DocumentsContract.deleteDocument(resolver, created) }
      if (!deleted) throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Delete the new document: the provider refused")
    } catch (cleanup: Exception) {
      throw failure.appendingCleanupFailure(cleanup, "the new document $created is left")
    }
    throw failure
  }

  private fun createdNameFailure(created: Uri, name: String): FileSystemException? {
    val actual = try {
      queries.displayName(created)
    } catch (error: FileSystemException) {
      return FileSystemException(error.code, "Create document: the provider did not confirm the name $name (${error.detail})", error)
    }
    return when (actual) {
      name -> null
      null -> FileSystemException(FileSystemErrorCode.IO_ERROR, "Create document: the provider gave no name for $name")
      else -> FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Create document: the provider would not use the name $name")
    }
  }

  /** One answer gives existence and kind: a second, failed query would pass the kind check. */
  override fun removeFile(idempotent: Boolean) {
    val document = documentOrNull()
    val row = document?.let { queryRow(it) }
    if (document == null || row == null) {
      if (idempotent) return
      throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Delete document: no document at this URI")
    }
    if (row.isDirectory) throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "The document is a directory")
    deleteDocument(document)
  }

  /** Providers delete the subtree with it. Existence and kind come from one answer. */
  override fun removeDirectory(idempotent: Boolean) {
    val document = documentOrNull()
    val row = document?.let { queryRow(it) }
    if (document == null || row == null) {
      if (idempotent) return
      throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Delete directory: no document at this URI")
    }
    if (!row.isDirectory) throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "The document is not a directory")
    deleteDocument(document)
  }

  private fun deleteDocument(document: Uri) {
    val deleted = ContentProviderErrors.map("Delete document") { DocumentsContract.deleteDocument(resolver, document) }
    if (!deleted) throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Delete document: the provider refused")
    listedKind = null
    if (deferredName != null) resolvedDocument = null
  }

  // Listing

  override fun list(): List<ChildEntry> = list(null)

  override fun list(control: FileReadControl?): List<ChildEntry> {
    return listingRows(control).map { row ->
      val file = SAFDocumentFile(
        tree, parent = this, deferredName = null, deferredIsDirectory = null,
        resolvedDocument = row.uri, listedName = row.name,
      )
      return@map ChildEntry(file, row.name, row.isDirectory)
    }
  }

  override fun listInfo(): List<EntryInfo> = listInfo(null)

  override fun listInfo(control: FileReadControl?): List<EntryInfo> = listingRows(control).map { it.toEntryInfo() }

  /** A bounded parent check distinguishes missing/wrong-kind from an empty child cursor. */
  private fun listingRows(control: FileReadControl? = null): List<SAFDocumentRow> {
    control?.beforeRead?.invoke()
    val document = documentOrNull()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "List directory: no document at this URI")
    val parent = queryRow(document)
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "List directory: no document at this URI")
    if (!parent.isDirectory) throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "The document is not a directory")
    return queries.children(document, control)
  }

  // Contents

  override fun readFully(): ByteBuffer {
    val document = requireFile("Read document")
    val bytes = ContentProviderErrors.map("Read document") {
      openInput(document).use { stream -> stream.readBytes() }
    }
    return ByteBuffer.allocateDirect(bytes.size).put(bytes).apply { flip() }
  }

  override fun forEachChunk(control: FileReadControl?, action: (ByteBuffer) -> Unit) {
    val document = requireFile("Read document")
    ContentProviderErrors.map("Read document") {
      openRequestInput(document, control).use { stream ->
        control?.onOpen?.invoke(progressSize(document))
        FileReadChunks.stream(stream, control, action)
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
    var document = documentOrNull()
    if (document == null || queryRow(document) == null) {
      createDocument(FileSystemMimeType.fromName(basename) ?: DEFAULT_MIME_TYPE, intermediates = false)
      document = documentOrNull()
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Write document: the document could not be created")
    } else {
      fileMetadata()
    }
    ContentProviderErrors.map("Write document") {
      openOutput(document, append).use { stream ->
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

  override fun openHandle(mode: FileOpenMode): FileHandleBackend {
    val document = requireFile("Open document")
    val providerMode = when (mode) {
      FileOpenMode.READ -> "r"
      FileOpenMode.WRITE, FileOpenMode.READWRITE -> "rw"
      FileOpenMode.APPEND -> "wa"
      FileOpenMode.TRUNCATE -> "wt"
    }
    return ContentHandle.open(openDescriptor(document, providerMode), mode)
  }

  override fun openSequentialRead(): FileHandleBackend =
    ContentHandle.openSequential(openDescriptor(requireFile("Open document"), "r"))

  private fun openDescriptor(document: Uri, providerMode: String): ParcelFileDescriptor =
    openMode("Open document", document, providerMode) { resolver.openFileDescriptor(document, providerMode) }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document: the provider returned no descriptor")

  // Relocation

  /** Missing capabilities select the legacy overwrite before the request commits. */
  internal fun canInstallCopy(staged: SAFDocumentFile): Boolean {
    val stagedDocument = staged.documentOrNull() ?: return false
    if (queries.flags(stagedDocument) and Document.FLAG_SUPPORTS_RENAME == 0) return false
    val old = documentOrNull()?.takeIf { queryRow(it) != null } ?: return true
    return queries.flags(old) and Document.FLAG_SUPPORTS_DELETE != 0
  }

  internal fun installCopy(staged: SAFDocumentFile, isDirectory: Boolean, onDeleted: () -> Unit) {
    val name = basename
    val document = staged.documentOrNull()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Replace copy: staging is missing")
    if (isDirectory) removeDirectory(idempotent = true) else removeFile(idempotent = true)
    onDeleted()
    var retainedName = staged.basename
    try {
      val renamed = ContentProviderErrors.map("Replace copy") {
        DocumentsContract.renameDocument(resolver, document, name)
      } ?: throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Replace copy: the provider refused the rename")
      staged.resolvedDocument = renamed
      retainedName = renamed.toString()
      val otherName = otherNameAfterRename(renamed, name)
      if (otherName != null) {
        retainedName = otherName
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Replace copy: the provider changed the requested name")
      }
      resolvedDocument = renamed
    } catch (error: Throwable) {
      val failure = FileSystemException.convert(error)
      throw FileSystemException(failure.code, "${failure.detail}; completed copy retained as '$retainedName'", error)
    }
  }

  override fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl?) {
    UnifiedFileCopy.copy(this, destination, isDirectory, overwrite, control)
  }

  /** Same folder and tree is a provider rename; anything else is a non-atomic copy then delete. */
  override fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl) {
    val target = destination as? SAFDocumentFile
    val name = target?.deferredName
    if (target != null && name != null && target.parent != null && target.parent.sameDocumentAs(parent) && target.tree == tree) {
      renameBeside(target, name, isDirectory, overwrite, control)
      return
    }
    control.copy()
    if (isDirectory) removeDirectory(idempotent = false) else removeFile(idempotent = false)
  }

  /** Commits before its first change. */
  private fun renameBeside(target: SAFDocumentFile, name: String, isDirectory: Boolean, overwrite: Boolean, control: MoveControl) {
    val document = documentOrNull()?.takeIf { queryRow(it) != null }
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Move document: no document at this URI")
    if (isDirectory) directoryMetadata() else fileMetadata()
    val existing = target.documentOrNull()?.let { target.queryRow(it) }
    if (existing != null) {
      if (!overwrite) {
        throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Move document: the destination already exists")
      }
      // overwrite replaces only an entry of the same kind, as every other relocation does.
      if (existing.isDirectory && !isDirectory) {
        throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Move document: a folder is in the way")
      }
      if (!existing.isDirectory && isDirectory) {
        throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "Move document: a file is in the way")
      }
    }
    control.commitRename()
    if (existing != null) {
      if (isDirectory) target.removeDirectory(idempotent = false) else target.removeFile(idempotent = false)
    }
    val renamed = ContentProviderErrors.map("Rename document") { DocumentsContract.renameDocument(resolver, document, name) }
      ?: throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Rename document: the provider refused")
    // Neither adopts a document under another name: this one keeps its URI, as after any refusal.
    val otherName = otherNameAfterRename(renamed, name)
    if (otherName != null) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Rename document: the provider named it '$otherName' instead of '$name'")
    }
    target.resolvedDocument = renamed
  }

  /** No answer means no other name: the rename happened and cannot be undone (ADR 0035). */
  private fun otherNameAfterRename(renamed: Uri, name: String): String? =
    queryString(renamed, Document.COLUMN_DISPLAY_NAME)?.takeIf { it != name }

  private fun sameDocumentAs(other: SAFDocumentFile?): Boolean {
    if (other == null) return false
    if (this === other) return true
    val mine = documentOrNull() ?: return false
    return mine == other.documentOrNull()
  }

  // Document resolution

  /** Null when the document does not exist yet. */
  internal fun documentOrNull(): Uri? {
    resolvedDocument?.let { return it }
    val parent = this.parent ?: return null
    val name = deferredName ?: return null
    val parentDocument = parent.documentOrNull() ?: return null
    val found = parent.queryChildren(parentDocument).firstOrNull { it.name == name } ?: return null
    listedKind = found.kind
    return found.uri.also { resolvedDocument = it }
  }

  private fun provisionalUri(): Uri {
    val parent = this.parent ?: return tree
    val parentId = DocumentsContract.getDocumentId(parent.documentOrNull() ?: parent.provisionalUri())
    val separator = if (parentId.endsWith(":")) "" else "/"
    return DocumentsContract.buildDocumentUriUsingTree(tree, "$parentId$separator$deferredName")
  }

  private fun requireFile(operation: String): Uri {
    val document = documentOrNull()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "$operation: no document at this URI")
    fileMetadata() ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "$operation: no document at this URI")
    return document
  }

  // Provider queries

  private fun queryRow(document: Uri): SAFDocumentRow? = queries.row(document)

  private fun queryChildren(document: Uri): List<SAFDocumentRow> = queries.children(document)

  private fun queryString(document: Uri, column: String): String? = queries.string(document, column)

  /** Progress only: a failed query gives an unknown total, not a rejection. */
  private fun progressSize(document: Uri): Long? {
    try {
      return queryRow(document)?.size
    } catch (_: FileSystemException) {
      return null
    }
  }

  private fun openRequestInput(document: Uri, control: FileReadControl?): InputStream {
    val descriptor = PickerSourceOpen.open(document, resolver, control?.cancellationSignal)
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document: no descriptor")
    try {
      return descriptor.createInputStream()
    } catch (error: Exception) {
      descriptor.close()
      throw error
    }
  }

  private fun openInput(document: Uri): InputStream =
    resolver.openInputStream(document)
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document: the provider returned no stream")

  private fun openOutput(document: Uri, append: Boolean): OutputStream {
    val mode = if (append) "wa" else "wt"
    return openMode("Open document for writing", document, mode) { resolver.openOutputStream(document, mode) }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open document for writing: the provider returned no stream")
  }

  /** A write mode refused while the document still has a row is `permissionDenied` (Drive: wa). */
  private inline fun <T> openMode(operation: String, document: Uri, mode: String, call: () -> T): T {
    if (mode == "r") return ContentProviderErrors.map(operation, call)
    return ContentProviderErrors.mapWriteOpen(operation, mode, { queryRow(document) != null }, call)
  }

  private companion object {
    const val DEFAULT_MIME_TYPE = "application/octet-stream"

    fun treeOf(uri: Uri): Uri =
      DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))

    /** `tree/<id>` names its root document. Decided from the path alone, so it needs no context. */
    fun documentUriOf(uri: Uri): Uri {
      val segments = uri.pathSegments
      if (segments.size >= 4 && segments[2] == "document") return uri
      return DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
    }
  }
}
