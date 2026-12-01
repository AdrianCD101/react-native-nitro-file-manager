package com.margelo.nitro.nitrofilemanager

import android.content.Intent
import android.provider.DocumentsContract

/** Builds the Storage Access Framework intents behind the `Picker` root. */
internal object PickerIntents {
  fun openDocument(types: List<String>, initialDirectory: PickerInitialLocation, multiple: Boolean): Intent {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = if (types.size == 1) types[0] else "*/*"
      if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
      putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    }
    initialDirectory.uri()?.let { intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, it) }
    return intent
  }

  /** The "save to" chooser. The system creates the document; the workflow streams into it afterwards. */
  fun createDocument(mimeType: String, displayName: String, initialDirectory: PickerInitialLocation): Intent {
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = mimeType
      putExtra(Intent.EXTRA_TITLE, displayName)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    }
    initialDirectory.uri()?.let { intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, it) }
    return intent
  }

  fun openTree(initialDirectory: PickerInitialLocation): Intent {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    }
    initialDirectory.uri()?.let { intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, it) }
    return intent
  }
}
