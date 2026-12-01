package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileReadControl
import java.util.ArrayDeque

/** Public API-21 metadata traversal for document ancestry: the uncommon bare-document/tree-grant
 * alias, and picked-folder relocation hazards where the provider cannot be asked (API 23-28).
 * IDs stay opaque. No hidden provider calls or API-29-only ancestry API are required. */
internal object PickerDocumentAncestry {
  /** Whether [targetId] lies in [tree], searched from the tree's root. */
  fun contains(resolver: ContentResolver, tree: Uri, targetId: String): Boolean =
    contains(resolver, tree, DocumentsContract.getTreeDocumentId(tree), setOf(targetId), control = null)

  /**
   * Whether any of [targetIds] is [startId] or lies below it, listing [tree]'s folders breadth
   * first. [control], when given, checks for a stop before each listing and passes its signal to
   * the provider.
   */
  fun contains(resolver: ContentResolver, tree: Uri, startId: String, targetIds: Set<String>, control: FileReadControl?): Boolean {
    val pending = ArrayDeque<String>()
    val visited = mutableSetOf<String>()
    pending.add(startId)
    while (!pending.isEmpty()) {
      val id = pending.removeFirst()
      if (id in targetIds) return true
      if (!visited.add(id)) continue
      control?.beforeRead?.invoke()
      val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
      val cursor = resolver.query(children, COLUMNS, null, null, null, control?.cancellationSignal)
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider could not verify document ancestry")
      if (cursor.use { visitChildren(it, targetIds, pending) }) return true
    }
    return false
  }

  /** Queues child directories for the search; true when a target is a direct child. */
  private fun visitChildren(cursor: Cursor, targetIds: Set<String>, pending: ArrayDeque<String>): Boolean {
    if (cursor.extras.getBoolean(DocumentsContract.EXTRA_LOADING, false)) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider has not finished loading document ancestry")
    }
    val idColumn = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
    val typeColumn = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)
    while (cursor.moveToNext()) {
      val childId = cursor.getString(idColumn) ?: continue
      if (childId in targetIds) return true
      if (cursor.getString(typeColumn) == DocumentsContract.Document.MIME_TYPE_DIR) pending.add(childId)
    }
    return false
  }

  private val COLUMNS = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_MIME_TYPE)
}
