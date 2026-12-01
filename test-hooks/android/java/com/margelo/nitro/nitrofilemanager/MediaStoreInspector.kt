package com.margelo.nitro.nitrofilemanager

import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.MediaStore

/** Test-only MediaStore readback for rows `Gallery.save` created. Runs on the I/O dispatcher. */
internal object MediaStoreInspector {
  private val absent = GalleryAssetInspection(false, GalleryMediaKind.OTHER, 0.0, 0.0, 0.0, false)

  private val projection = arrayOf(
    MediaStore.MediaColumns.MIME_TYPE,
    MediaStore.MediaColumns.WIDTH,
    MediaStore.MediaColumns.HEIGHT,
    MediaStore.MediaColumns.DURATION,
  )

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
      return GalleryAssetInspection(
        true, kind, it.getInt(1).toDouble(), it.getInt(2).toDouble(), durationMs / 1000.0, decodable(uri, kind)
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
