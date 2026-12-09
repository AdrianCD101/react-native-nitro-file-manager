package com.margelo.nitro.nitrofilemanager

import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore

/** Test-only MediaStore readback for rows `Gallery.save` created. Runs on the I/O dispatcher. */
internal object MediaStoreInspector {
  private val absent = GalleryAssetInspection(false, GalleryMediaKind.OTHER, 0.0, 0.0, 0.0, false, null)

  /** RELATIVE_PATH exists from API 29, the first level `Gallery.save` supports. */
  private val projection = buildList {
    add(MediaStore.MediaColumns.MIME_TYPE)
    add(MediaStore.MediaColumns.WIDTH)
    add(MediaStore.MediaColumns.HEIGHT)
    add(MediaStore.MediaColumns.DURATION)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) add(MediaStore.MediaColumns.RELATIVE_PATH)
  }.toTypedArray()

  fun inspect(uri: Uri): GalleryAssetInspection {
    val resolver = ApplicationContext.application().contentResolver
    val cursor = resolver.query(uri, projection, null, null, null) ?: return absent
    cursor.use {
      if (!it.moveToFirst()) return absent
      val mime = it.getString(0).orEmpty()
      val kind = when {
        mime.startsWith("image/", ignoreCase = true) -> GalleryMediaKind.IMAGE
        mime.startsWith("video/", ignoreCase = true) -> GalleryMediaKind.VIDEO
        else -> GalleryMediaKind.OTHER
      }
      val durationMs = if (it.isNull(3)) 0L else it.getLong(3)
      val relativePath = if (it.columnCount > 4 && !it.isNull(4)) it.getString(4) else null
      return GalleryAssetInspection(
        true, kind, it.getInt(1).toDouble(), it.getInt(2).toDouble(), durationMs / 1000.0, decodable(uri, kind),
        relativePath,
      )
    }
  }

  fun delete(uris: List<Uri>): Int {
    val resolver = ApplicationContext.application().contentResolver
    return uris.count { resolver.delete(it, null, null) == 1 }
  }

  private fun decodable(uri: Uri, kind: GalleryMediaKind): Boolean = when (kind) {
    GalleryMediaKind.VIDEO -> {
      val retriever = MediaMetadataRetriever()
      try {
        retriever.setDataSource(ApplicationContext.application(), uri)
        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes"
      } finally {
        retriever.release()
      }
    }
    GalleryMediaKind.IMAGE -> ApplicationContext.application().contentResolver.openInputStream(uri)?.use { stream ->
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeStream(stream, null, options)
      options.outWidth > 0 && options.outHeight > 0
    } ?: false
    GalleryMediaKind.OTHER -> false
  }
}
