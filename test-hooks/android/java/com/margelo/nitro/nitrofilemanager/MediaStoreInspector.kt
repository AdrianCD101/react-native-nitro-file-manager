package com.margelo.nitro.nitrofilemanager

import android.database.Cursor
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore

/** Test-only MediaStore readback for rows `Gallery.save` created. Runs on the I/O dispatcher. */
internal object MediaStoreInspector {
  private val absent = GalleryAssetInspection(
    found = false, mediaKind = GalleryMediaKind.OTHER, pixelWidth = 0.0, pixelHeight = 0.0,
    durationSeconds = 0.0, decodable = false, relativePath = null,
  )

  /** Where RELATIVE_PATH sits in [projection], when the projection has it. */
  private const val RELATIVE_PATH_COLUMN = 4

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
      return GalleryAssetInspection(
        found = true, mediaKind = kind, pixelWidth = it.getInt(1).toDouble(), pixelHeight = it.getInt(2).toDouble(),
        durationSeconds = durationMs / 1000.0, decodable = decodable(uri, kind), relativePath = relativePathOf(it),
      )
    }
  }

  /** The row's RELATIVE_PATH; null below API 29, where the projection does not ask for it. */
  private fun relativePathOf(cursor: Cursor): String? =
    if (cursor.columnCount > RELATIVE_PATH_COLUMN && !cursor.isNull(RELATIVE_PATH_COLUMN)) {
      cursor.getString(RELATIVE_PATH_COLUMN)
    } else {
      null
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
