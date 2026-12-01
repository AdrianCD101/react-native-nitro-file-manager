package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract

/** Provider IDs are opaque. Only documented tree/document URI structure is inspected. */
internal object PickerGrantIdentity {
  /** DocumentsContract.isTreeUri is public only from API 24. This documented path
   * structure is available on API 21; IDs themselves remain opaque components. */
  fun isTree(uri: Uri): Boolean {
    val segments = uri.pathSegments
    return uri.scheme == ContentResolver.SCHEME_CONTENT && segments.size >= 2 && segments[0] == "tree"
  }

  fun isTreeRoot(uri: Uri): Boolean = isTree(uri) && uri.pathSegments.size == 2

  fun root(uri: Uri): Uri {
    if (!isTree(uri)) return uri
    return DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))
  }

  /** Pure access dependency, suitable for synchronous lease bookkeeping. A tree
   * grant covers its tree-document spelling, not a bare /document/id alias. */
  fun coversAccess(grant: Uri, entry: Uri): Boolean {
    return grant == entry || (isTreeRoot(grant) && isTree(entry) && root(entry) == root(grant))
  }

  /** Find an access-capable spelling without changing the provider's document ID.
   * Ancestry queries run only on the registry IO owner when borrowing a different tree. */
  fun findAccess(grant: Uri, entry: Uri, resolver: ContentResolver): PickerDurableAccess? {
    if (coversAccess(grant, entry)) return PickerDurableAccess(grant, entry)
    if (grant.authority != entry.authority || !isTreeRoot(grant)) return null
    val id = documentId(entry) ?: return null
    if (PickerDocumentAncestry.contains(resolver, grant, id)) {
      return PickerDurableAccess(grant, DocumentsContract.buildDocumentUriUsingTree(grant, id))
    }
    return null
  }

  /** The document ID of a bare document, tree root, or tree-document URI. */
  fun documentId(uri: Uri): String? {
    val segments = uri.pathSegments
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return null
    if (isTreeRoot(uri)) return DocumentsContract.getTreeDocumentId(uri)
    if ((segments.size == 2 && segments[0] == "document") ||
      (isTree(uri) && segments.size == 4 && segments[2] == "document")
    ) return DocumentsContract.getDocumentId(uri)
    return null
  }
}
