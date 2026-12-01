package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.net.Uri
import android.os.CancellationSignal
import android.provider.DocumentsContract
import com.margelo.nitro.nitrofilemanager.unifiedfile.EntryKind
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

internal object PickerEntryValidation {
  fun requireExists(file: UnifiedFile, directory: Boolean, resolver: ContentResolver, cancellationSignal: CancellationSignal? = null) {
    val uri = Uri.parse(file.uri)
    val isDirectory = if (uri.scheme == "content") providerIsDirectory(uri, resolver, cancellationSignal) else file.existingKind() == EntryKind.DIRECTORY
    if (isDirectory != directory) {
      throw FileSystemException(if (directory) FileSystemErrorCode.NOT_A_DIRECTORY else FileSystemErrorCode.IS_A_DIRECTORY, "The entry is not the expected kind")
    }
    NativeLifetime.keepAlive(file)
  }

  /** Queries provider metadata, never ContentProviderFile.fileMetadata's size-counting fallback. */
  private fun providerIsDirectory(uri: Uri, resolver: ContentResolver, cancellationSignal: CancellationSignal?): Boolean {
    val type = resolver.getType(uri)
    if (!DocumentsContract.isDocumentUri(ApplicationContext.application(), uri) && !PickerGrantIdentity.isTree(uri)) {
      // Opening a descriptor verifies existence/access without reading the stream's bytes.
      val descriptor = if (cancellationSignal == null) {
        resolver.openAssetFileDescriptor(uri, "r")
      } else {
        PickerSourceOpen.open(uri, resolver, cancellationSignal)
      }
      descriptor?.use { } ?: throw missing()
      return type == DocumentsContract.Document.MIME_TYPE_DIR
    }
    val cursor = resolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_MIME_TYPE), null, null, null)
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider returned no metadata")
    return cursor.use {
      if (!it.moveToFirst()) throw missing()
      val index = it.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
      val mime = if (index < 0 || it.isNull(index)) type else it.getString(index)
      mime == DocumentsContract.Document.MIME_TYPE_DIR
    }
  }

  private fun missing() = FileSystemException(FileSystemErrorCode.NOT_FOUND, "The saved entry no longer exists")
}
