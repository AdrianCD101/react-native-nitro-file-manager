package com.nitrofilemanagerexample

import android.database.Cursor
import android.database.MatrixCursor
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException

/**
 * A Storage Access Framework provider for the SAF harness suite. It serves
 * `cacheDir/harness-saf/` as one tree whose document IDs are `root` for the
 * directory itself and `root/<relative path>` below it, so tests can seed and
 * inspect the tree through `file://` and drive it through
 * `content://com.nitrofilemanagerexample.documents/tree/root`.
 * The root also exposes two read-only AP-3 aliases when their backing files
 * exist: `root/ap3-first/report.txt` and `root/ap3-second/report.txt`.
 *
 * Names starting with `readonly-` refuse writes, renames, deletion and (for directories) child creation with
 * `SecurityException`, which is how real providers refuse. Names starting with
 * `mime-png-` report `image/png` whatever their bytes or extension (metadata that
 * disagrees with content, for M5 and M7). Names starting with `mime-wildcard-` report the wildcard type (star slash star) whatever their
 * extension (wildcard metadata, M4). Names starting with `mime-generic-` report
 * `application/octet-stream` whatever their extension (generic metadata on a `.png` name, M4 and M7). Names listed in `UNSAFE_DISPLAY_NAMES`
 * report a hostile `DISPLAY_NAME` (`../`, an absolute path, a control character)
 * while the backing file keeps its safe name (M6). Deleting a document through
 * the provider revokes its URI grants, as the system `ExternalStorageProvider` does;
 * deleting a backing file through `file://` does not. Names starting with
 * `unsupportedmode-` refuse `wa` and `rw` with `FileNotFoundException("Unsupported mode: <mode>")`
 * before looking at the document, as Google Drive's provider does (T-63). Names starting
 * with `slowopen-` block a read open like a cloud download that honours its
 * `CancellationSignal` ([HarnessSlowOpen], T-64). A folder whose name starts with `loading-`
 * lists its children with `EXTRA_LOADING` set, as a provider still fetching them does, and one
 * whose name starts with `nocursor-` lists no cursor at all. Faults armed through
 * [HarnessCopyFaults] fail a rename, one metadata query or one `isChildDocument` call, or leave
 * one child out of one listing.
 *
 * A second tree, `content://com.nitrofilemanagerexample.documents/tree/opaque`, serves
 * `cacheDir/harness-saf-opaque/` with document IDs that reveal no parent ([HarnessOpaqueIds]).
 * It is not listed as a root, so the system picker never offers it.
 */
class HarnessDocumentsProvider : DocumentsProvider() {
  override fun onCreate(): Boolean = true

  override fun queryRoots(projection: Array<String>?): Cursor {
    val cursor = MatrixCursor(projection ?: ROOT_COLUMNS)
    cursor.newRow()
      .add(Root.COLUMN_ROOT_ID, ROOT_ID)
      .add(Root.COLUMN_DOCUMENT_ID, ROOT_ID)
      .add(Root.COLUMN_TITLE, "Harness")
      // FLAG_SUPPORTS_IS_CHILD is what lets ACTION_OPEN_DOCUMENT_TREE list this root.
      .add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_CREATE or Root.FLAG_SUPPORTS_IS_CHILD)
      .add(Root.COLUMN_ICON, applicationInfo.icon)
    return cursor
  }

  override fun queryDocument(documentId: String, projection: Array<String>?): Cursor? {
    HarnessListingProbe.record(context, "metadata", documentId)
    if (!HarnessCopyFaults.metadata(context, documentId)) return null
    val cursor = MatrixCursor(projection ?: DOCUMENT_COLUMNS)
    val file = fileFor(documentId)
    if (documentId.startsWith("$ROOT_ID/listing/") && file.name.startsWith("row-only-")) {
      throw SecurityException("Metadata is available only in the parent listing")
    }
    if (file.exists()) addRow(cursor, documentId, file)
    return cursor
  }

  override fun queryChildDocuments(parentDocumentId: String, projection: Array<String>?, sortOrder: String?): Cursor? {
    HarnessListingProbe.record(context, "children", parentDocumentId)
    val cursor = MatrixCursor(projection ?: DOCUMENT_COLUMNS)
    val parent = fileFor(parentDocumentId)
    if (parent.name.startsWith("unlistable-")) throw SecurityException("Directory cannot be listed")
    if (!parent.isDirectory) throw FileNotFoundException("No directory for $parentDocumentId")
    if (parent.name.startsWith(NO_CURSOR_PREFIX)) return null
    if (parent.name.startsWith(LOADING_PREFIX)) cursor.extras = Bundle().apply { putBoolean(DocumentsContract.EXTRA_LOADING, true) }
    for (child in parent.listFiles().orEmpty().sortedBy { it.name }) {
      val id = childId(parentDocumentId, child.name)
      if (HarnessCopyFaults.omitsFromListing(context, id)) continue
      addRow(cursor, id, child)
    }
    addAliasRows(cursor, parentDocumentId)
    return cursor
  }

  /** The read-only aliases [parentDocumentId] lists besides its own children, when their files exist. */
  private fun addAliasRows(cursor: MatrixCursor, parentDocumentId: String) {
    val aliases = when (parentDocumentId) {
      ROOT_ID -> AP3_ALIASES
      "$ROOT_ID/listing" -> LISTING_ALIASES
      else -> return
    }
    for ((aliasId, backingPath) in aliases) {
      val backing = fileFor("$ROOT_ID/$backingPath")
      if (backing.isFile) addRow(cursor, "$ROOT_ID/$aliasId", backing)
    }
  }

  override fun isChildDocument(parentDocumentId: String, documentId: String): Boolean {
    // Recorded under the folder asked about. The framework's own tree checks ask about the tree
    // root, `root`, which is outside the scopes the suites record.
    HarnessListingProbe.record(context, "isChild", parentDocumentId)
    HarnessCopyFaults.requireChildCheck(context, parentDocumentId)
    val parent = pathOf(parentDocumentId)
    val document = pathOf(documentId)
    return document.startsWith("$parent/") || document == parent
  }

  override fun openDocument(documentId: String, mode: String, signal: CancellationSignal?): ParcelFileDescriptor {
    HarnessListingProbe.record(context, "open", documentId)
    val file = fileFor(documentId)
    if (documentId.startsWith("$ROOT_ID/listing/") && file.name.startsWith("row-only-")) {
      throw SecurityException("Document content cannot be opened")
    }
    if (mode == "wa" && file.name.startsWith("noappend-")) throw UnsupportedOperationException("Append is not supported")
    if (mode in UNSUPPORTED_MODES && file.name.startsWith(UNSUPPORTED_MODE_PREFIX)) throw FileNotFoundException("Unsupported mode: $mode")
    if (mode != "r" && (isReadOnlyAlias(documentId) || file.name.startsWith(READ_ONLY_PREFIX))) {
      throw SecurityException("Document is read-only: $documentId")
    }
    if (!file.isFile) throw FileNotFoundException("No document for $documentId")
    if (mode == "r" && file.name.startsWith(HarnessSlowOpen.PREFIX)) return HarnessSlowOpen.open(context, file, signal)
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
  }

  override fun createDocument(parentDocumentId: String, mimeType: String, displayName: String): String {
    val documentId = childId(parentDocumentId, displayName)
    HarnessListingProbe.record(context, "create:$mimeType", documentId)
    val parent = fileFor(parentDocumentId)
    if (!parent.isDirectory) throw FileNotFoundException("No directory for $parentDocumentId")
    if (parent.name.startsWith(READ_ONLY_PREFIX)) throw SecurityException("Directory is read-only: $parentDocumentId")
    val target = File(parent, displayName)
    if (target.exists()) throw IllegalStateException("A document named $displayName already exists")
    val created = if (mimeType == Document.MIME_TYPE_DIR) target.mkdir() else target.createNewFile()
    if (!created) throw IllegalStateException("Could not create $displayName")
    return documentId
  }

  override fun deleteDocument(documentId: String) {
    val file = fileFor(documentId)
    HarnessCopyFaults.requireDelete(context, file)
    if (isReadOnlyAlias(documentId) || file.name.startsWith(READ_ONLY_PREFIX)) {
      throw SecurityException("Document cannot be deleted: $documentId")
    }
    if (!file.exists()) throw FileNotFoundException("No document for $documentId")
    if (!file.deleteRecursively()) throw IllegalStateException("Could not delete $documentId")
    // As ExternalStorageProvider does: a deleted document keeps no URI grants, so a
    // persisted grant on it (bare document or tree spelling) disappears with it.
    revokeDocumentPermission(documentId)
  }

  override fun renameDocument(documentId: String, displayName: String): String {
    val file = fileFor(documentId)
    if (isReadOnlyAlias(documentId) || file.name.startsWith(READ_ONLY_PREFIX)) {
      throw SecurityException("Document cannot be renamed: $documentId")
    }
    if (!file.exists()) throw FileNotFoundException("No document for $documentId")
    val requestedName = HarnessCopyFaults.rename(context, displayName)
    val target = File(file.parentFile, requestedName)
    if (target.exists()) throw IllegalStateException("A document named $displayName already exists")
    if (!file.renameTo(target)) throw IllegalStateException("Could not rename $documentId")
    if (HarnessOpaqueIds.relativePath(documentId) != null) return HarnessOpaqueIds.renamed(documentId, requestedName)
    return documentId.substringBeforeLast('/') + "/" + requestedName
  }

  override fun getDocumentType(documentId: String): String {
    HarnessListingProbe.record(context, "type", documentId)
    return typeOf(fileFor(documentId))
  }

  private fun addRow(cursor: MatrixCursor, documentId: String, file: File) {
    val row = cursor.newRow()
    for (column in cursor.columnNames) {
      when (column) {
        Document.COLUMN_DOCUMENT_ID -> row.add(documentId)
        Document.COLUMN_DISPLAY_NAME -> row.add(UNSAFE_DISPLAY_NAMES[file.name] ?: file.name)
        Document.COLUMN_MIME_TYPE -> row.add(if (file.name == "unknown-metadata") null else typeOf(file))
        Document.COLUMN_SIZE -> row.add(if (file.isFile && !file.name.startsWith("unknown-size") && file.name != "unknown-metadata") file.length() else null)
        Document.COLUMN_LAST_MODIFIED -> row.add(if (file.name == "unknown-metadata") null else file.lastModified())
        Document.COLUMN_FLAGS -> row.add(flagsOf(file, readOnly = isReadOnlyAlias(documentId)))
        else -> row.add(null)
      }
    }
  }

  private fun flagsOf(file: File, readOnly: Boolean = false): Int {
    if (readOnly || file.name.startsWith(READ_ONLY_PREFIX)) return 0
    var flags = Document.FLAG_SUPPORTS_DELETE or Document.FLAG_SUPPORTS_RENAME
    if (file.isDirectory) flags = flags or Document.FLAG_DIR_SUPPORTS_CREATE else flags = flags or Document.FLAG_SUPPORTS_WRITE
    return HarnessCopyFaults.flags(context, file, flags)
  }

  private fun typeOf(file: File): String {
    if (file.isDirectory) return Document.MIME_TYPE_DIR
    if (file.name.startsWith(METADATA_PNG_PREFIX)) return "image/png"
    if (file.name.startsWith(METADATA_GENERIC_PREFIX)) return "application/octet-stream"
    if (file.name.startsWith(METADATA_WILDCARD_PREFIX)) return "*/*"
    val extension = file.name.substringAfterLast('.', missingDelimiterValue = "")
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase()) ?: "application/octet-stream"
  }

  /** The backing file for a document ID in either tree; anything that escapes its root is not a document. */
  private fun fileFor(documentId: String): File {
    val context = context ?: throw IllegalStateException("Provider is not attached to a context")
    val opaque = HarnessOpaqueIds.relativePath(documentId)
    if (opaque != null) {
      val root = File(context.cacheDir, HarnessOpaqueIds.BACKING_DIRECTORY)
      return if (opaque.isEmpty()) root else File(root, validRelative(opaque, documentId))
    }
    val root = File(context.cacheDir, BACKING_DIRECTORY)
    if (documentId == ROOT_ID) return root
    if (!documentId.startsWith("$ROOT_ID/")) throw FileNotFoundException("Unknown document $documentId")
    val relative = validRelative(documentId.removePrefix("$ROOT_ID/"), documentId)
    return File(root, AP3_ALIASES[relative] ?: LISTING_ALIASES[relative] ?: relative)
  }

  /** [relative] when each of its segments names a child, so it cannot escape its root. */
  private fun validRelative(relative: String, documentId: String): String {
    if (relative.isEmpty() || relative.split('/').any { it.isEmpty() || it == "." || it == ".." }) {
      throw FileNotFoundException("Invalid document $documentId")
    }
    return relative
  }

  /** The ID of [name] inside the folder [parentDocumentId], in that folder's tree. */
  private fun childId(parentDocumentId: String, name: String): String {
    if (HarnessOpaqueIds.relativePath(parentDocumentId) != null) return HarnessOpaqueIds.child(parentDocumentId, name)
    return "$parentDocumentId/$name"
  }

  /** Both trees in one path space for [isChildDocument]: an opaque ID becomes `opaque/<path>`. */
  private fun pathOf(documentId: String): String {
    val opaque = HarnessOpaqueIds.relativePath(documentId) ?: return documentId
    return if (opaque.isEmpty()) HarnessOpaqueIds.ROOT_ID else "${HarnessOpaqueIds.ROOT_ID}/$opaque"
  }

  private fun isReadOnlyAlias(documentId: String): Boolean {
    if (!documentId.startsWith("$ROOT_ID/")) return false
    val relative = documentId.removePrefix("$ROOT_ID/")
    return AP3_ALIASES.containsKey(relative) || LISTING_ALIASES.containsKey(relative)
  }

  private val applicationInfo get() = context!!.applicationInfo

  private companion object {
    const val ROOT_ID = "root"
    const val BACKING_DIRECTORY = "harness-saf"
    const val READ_ONLY_PREFIX = "readonly-"
    const val LOADING_PREFIX = "loading-"
    const val NO_CURSOR_PREFIX = "nocursor-"
    const val UNSUPPORTED_MODE_PREFIX = "unsupportedmode-"
    val UNSUPPORTED_MODES = setOf("wa", "rw")
    const val METADATA_PNG_PREFIX = "mime-png-"
    const val METADATA_GENERIC_PREFIX = "mime-generic-"
    const val METADATA_WILDCARD_PREFIX = "mime-wildcard-"
    val UNSAFE_DISPLAY_NAMES = mapOf(
      "evil-dotdot.txt" to "../report.txt",
      "evil-absolute.txt" to "/data/local/tmp/absolute.txt",
      "evil-control.txt" to "ctrl\u0001name.txt",
    )
    val AP3_ALIASES = mapOf(
      "ap3-first/report.txt" to "first/report.txt",
      "ap3-second/report.txt" to "second/report.txt",
    )
    val LISTING_ALIASES = mapOf(
      "listing/alias-first" to "listing/first/report.txt",
      "listing/alias-second" to "listing/second/report.txt",
    )
    val ROOT_COLUMNS = arrayOf(
      Root.COLUMN_ROOT_ID,
      Root.COLUMN_DOCUMENT_ID,
      Root.COLUMN_TITLE,
      Root.COLUMN_FLAGS,
      Root.COLUMN_ICON,
    )
    val DOCUMENT_COLUMNS = arrayOf(
      Document.COLUMN_DOCUMENT_ID,
      Document.COLUMN_DISPLAY_NAME,
      Document.COLUMN_MIME_TYPE,
      Document.COLUMN_SIZE,
      Document.COLUMN_LAST_MODIFIED,
      Document.COLUMN_FLAGS,
    )
  }
}
