package com.margelo.nitro.nitrofilemanager

import android.os.Build
import android.provider.MediaStore
import androidx.annotation.ChecksSdkIntAtLeast
import com.margelo.nitro.nitrofilemanager.unifiedfile.EntryKind
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Gallery's MIME and platform preflight, followed by a validated pending-row insert. */
internal object GalleryMediaStore {
  /** Whether this device can save media: API 29 and later, where a pending row needs no storage permission. */
  @get:ChecksSdkIntAtLeast(api = Build.VERSION_CODES.Q)
  val isSupported: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

  /** Saves into [album] below Pictures/ when given, else into the collection's default folder. */
  fun save(source: UnifiedFile, album: String?): String {
    if (source.existingKind() != EntryKind.FILE) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Gallery.save requires a file, not a directory")
    }
    val mime = source.mimeType
    val isMediaMime = mime?.let { value ->
      val mediaType = value.substringBefore('/')
      MimeTypeToken.isMimeType(value) &&
        (mediaType.equals("image", ignoreCase = true) || mediaType.equals("video", ignoreCase = true))
    } == true
    if (!isMediaMime) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Gallery.save requires an image or video MIME type")
    }
    if (!isSupported) {
      throw FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Gallery.save requires Android API 29 or later; legacy storage permission is not requested")
    }
    val collection = if (mime.startsWith("image/", ignoreCase = true)) {
      MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    } else {
      MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    }
    val relativePath = album?.let(GalleryAlbum::relativePath)
    return MediaStoreInsert.insert(
      source, collection, source.basename, mime,
      relativePath = relativePath, validateMedia = true, gate = GalleryInsertGate,
    )
  }

}
