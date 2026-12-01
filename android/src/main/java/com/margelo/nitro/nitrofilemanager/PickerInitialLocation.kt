package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile

/** Snapshot the backend before dispatch. A concurrent relocation of the Directory
 * wrapper must not drop the access lease backing an outstanding chooser's hint. */
internal class PickerInitialLocation(entry: HybridFileSystemEntrySpec?) {
  private val provided = entry != null
  private val target = entry?.let { FileSystemRelocation.target(it) }

  fun uri(): Uri? {
    if (!provided) return null
    val target = target
    if (target == null || !target.isDirectory) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "initialDirectory must be a Directory from this library")
    }
    val uri = Uri.parse(target.file.uri)
    if (PickerGrantIdentity.isTree(uri)) return uri
    return (target.file as? JavaFile)?.let { publicDirectoryUri(it) }
  }

  /** Translate only the public primary-volume folders exposed by FileSystem into SAF hints. */
  @Suppress("DEPRECATION")
  private fun publicDirectoryUri(file: JavaFile): Uri? {
    val type = listOf(
      Environment.DIRECTORY_DOWNLOADS,
      Environment.DIRECTORY_DCIM,
      Environment.DIRECTORY_PICTURES,
      Environment.DIRECTORY_MOVIES,
      Environment.DIRECTORY_MUSIC,
    ).firstOrNull {
      val directory = Environment.getExternalStoragePublicDirectory(it)
      file.location.path == FileUri.fromPath(directory.absolutePath, isDirectory = true).path
    } ?: return null
    return DocumentsContract.buildTreeDocumentUri("com.android.externalstorage.documents", "primary:$type")
  }

  fun keepAlive() { target?.file?.let { NativeLifetime.keepAlive(it) } }
}
