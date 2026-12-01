package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.net.Uri
import android.provider.DocumentsContract

/** A document URI split into its parent document and display name when its ID shape allows it. */
internal class SAFDocumentLineage(val document: Uri, val parentDocument: Uri?, val name: String?) {
  companion object {
    fun of(tree: Uri, document: Uri): SAFDocumentLineage {
      val id = DocumentsContract.getDocumentId(document)
      val slash = id.lastIndexOf('/')
      if (slash > 0) {
        return SAFDocumentLineage(
          document,
          DocumentsContract.buildDocumentUriUsingTree(tree, id.substring(0, slash)),
          id.substring(slash + 1),
        )
      }
      val colon = id.indexOf(':')
      if (colon in 0 until id.length - 1) {
        return SAFDocumentLineage(
          document,
          DocumentsContract.buildDocumentUriUsingTree(tree, id.substring(0, colon + 1)),
          id.substring(colon + 1),
        )
      }
      return SAFDocumentLineage(document, null, null)
    }
  }
}
