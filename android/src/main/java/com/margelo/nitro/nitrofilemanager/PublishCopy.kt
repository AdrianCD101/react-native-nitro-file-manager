package com.margelo.nitro.nitrofilemanager

import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.ChecksSdkIntAtLeast
import com.margelo.nitro.nitrofilemanager.unifiedfile.EntryKind
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Downloads insert. Source preflight and option validation precede every destination write. */
internal object PublishCopy {
  /** The Downloads collection exists from API 29. */
  @get:ChecksSdkIntAtLeast(api = Build.VERSION_CODES.Q)
  val isSupported: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

  /** The row's MIME type keeps MediaStore from renaming it ([PublishMimeType]). */
  fun copy(source: UnifiedFile, options: PublishRequest?, operation: HybridPublishOperation): HybridFileSpec {
    operation.requireActive()
    if (source.existingKind() == EntryKind.DIRECTORY) {
      throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Publish requires a file")
    }
    val name = options?.name ?: source.basename
    PublishName.validateName(name)
    options?.folder?.let { PublishName.validateFolder(it) }
    if (!isSupported) {
      throw FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Publish requires Android API 29 or later; legacy storage permission is not requested")
    }
    val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    val relative = Environment.DIRECTORY_DOWNLOADS + "/" + (options?.folder?.let { "$it/" } ?: "")
    val uri = MediaStoreInsert.insert(source, collection, name,
      PublishMimeType.forName(name, source.mimeType), relativePath = relative,
      gate = PublishInsertGate(operation, FirstStepHoldSeam.publish.take()))
    val result = HybridFile(uri)
    // Cache the provider name on this copy worker so the first JS basename read needs no query.
    result.basename
    return result
  }
}
