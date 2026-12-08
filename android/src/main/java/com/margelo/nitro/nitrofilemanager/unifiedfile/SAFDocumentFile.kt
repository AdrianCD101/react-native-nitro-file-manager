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
 * The Storage Access Framework backend: a document inside a tree the user granted
 * through the system picker, addressed by a `content://<authority>/tree/...` URI.
 * Unlike a generic provider document, a tree document has a kind, children, a
 * parent, and can be created, renamed, and deleted through `DocumentsContract`.
 *
 * SAF names documents by provider-specific ID, not by name, so a child that does
 * not exist yet has no URI of its own. Such a child is *deferred*: it knows its
   * [parent] and [deferredName], finds its document by listing the parent when it already
 * exists, and adopts the URI the provider returns from `createDocument` or
 * `renameDocument`. Until then [uri] is a provisional spelling built from the
 * parent's document ID, which matches path-shaped providers exactly and is
 * replaced by the real URI as soon as the provider answers.
 */
class SAFDocumentFile private constructor(
  /** The granted tree, `content://<authority>/tree/<treeId>`; every document URI is built against it. */
  private val tree: Uri,
  /** The folder holding this document, when its ID or the way it was reached shows one. */
  internal val parent: SAFDocumentFile?,
  /** The display name of a deferred child; null when this object was created from a real document URI. */
  private val deferredName: String?,
  /** The directory-ness a deferred child was asked for; null when the provider decides. */
  private val deferredIsDirectory: Boolean?,
  @Volatile private var resolvedDocument: Uri?,
  /** A listed display name is descriptive only; it must never be used to re-resolve an ID. */
  private val listedName: String? = null,
) : UnifiedFile {
  private val queries = SAFDocumentQuery(tree)

  /**
   * The kind the parent listing showed when it found this deferred child, so a check can learn
   * it without asking the provider again. Null until a listing finds the child, and again once
   * this object creates or deletes its document.
   */
  @Volatile internal var listedKind: EntryKind? = null
    private set

  /**
   * Wrap a JS-supplied tree or tree-document URI. When the document ID is
   * path-shaped (`root/a/b`, or `primary:a/b` as the system provider spells it),
   * the parent chain is derived from it so a document that does not exist yet can
   * still be created and `parentUri` is known; an opaque ID has no derivable parent.
   */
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

  /** Ask the provider to create this deferred child under its parent, creating the parent chain when [intermediates]. */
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

  /**
   * Providers may alter the name to avoid a clash, and the caller asked for [name] exactly. Unless
   * the provider confirms it, the new document is deleted and the create rejects. A failed delete
   * is added to the message with the document it left (ADR 0035).
   */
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

  /**
   * Why the provider's answer does not confirm [name] for [created], or null when it does. Another
   * name is `alreadyExists`. No answer is the failed query's code, or `ioError` when the provider
   * gives no name.
   */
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

  /** Existence and kind come from one answer: a second query that failed would pass the kind check. */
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

  /** Providers delete a directory's subtree with it. Existence and kind come from one answer, as in [removeFile]. */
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

  /** Install a completed sibling, adopting the provider's new document identity. */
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

  /**
   * A destination beside this document in the same tree is a provider rename;
   * anything else is copy then delete, which is not atomic.
   */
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

  /** A provider rename to [name] in this document's folder. It commits before its first change. */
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
    // Neither object adopts a document under another name: this one keeps its URI, as after any rejected rename.
    val otherName = otherNameAfterRename(renamed, name)
    if (otherName != null) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Rename document: the provider named it '$otherName' instead of '$name'")
    }
    target.resolvedDocument = renamed
  }

  /**
   * The name the provider gave a document it renamed to [name], when that is another name. A check
   * that gets no answer finds none: the rename happened and cannot be undone (ADR 0035).
   */
  private fun otherNameAfterRename(renamed: Uri, name: String): String? =
    queryString(renamed, Document.COLUMN_DISPLAY_NAME)?.takeIf { it != name }

  private fun sameDocumentAs(other: SAFDocumentFile?): Boolean {
    if (other == null) return false
    if (this === other) return true
    val mine = documentOrNull() ?: return false
    return mine == other.documentOrNull()
  }

  // Document resolution

  /** The real document URI, finding a deferred child in its parent's listing; null when it does not exist yet. */
  internal fun documentOrNull(): Uri? {
    resolvedDocument?.let { return it }
    val parent = this.parent ?: return null
    val name = deferredName ?: return null
    val parentDocument = parent.documentOrNull() ?: return null
    val found = parent.queryChildren(parentDocument).firstOrNull { it.name == name } ?: return null
    listedKind = found.kind
    return found.uri.also { resolvedDocument = it }
  }

  /** Spelling for a child that does not exist yet: the parent's document ID extended by the name. */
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

  /** A size read only to report progress: a failed query gives an unknown total, not a rejection. */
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

  /**
   * Open [document] in [mode] with the shared refusal mapping. A write mode refused with
   * `FileNotFoundException` while the document still has a row is `permissionDenied`
   * ([ContentProviderErrors.mapWriteOpen]), as Google Drive refuses `wa`.
   */
  private inline fun <T> openMode(operation: String, document: Uri, mode: String, call: () -> T): T {
    if (mode == "r") return ContentProviderErrors.map(operation, call)
    return ContentProviderErrors.mapWriteOpen(operation, mode, { queryRow(document) != null }, call)
  }

  private companion object {
    const val DEFAULT_MIME_TYPE = "application/octet-stream"

    fun treeOf(uri: Uri): Uri =
      DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))

    /**
     * A tree root URI (`tree/<id>`) names its root document; a tree-document URI
     * (`tree/<id>/document/<docId>`) names the document directly. Decided from the
     * path alone so no context is needed.
     */
    fun documentUriOf(uri: Uri): Uri {
      val segments = uri.pathSegments
      if (segments.size >= 4 && segments[2] == "document") return uri
      return DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
    }
  }
}
