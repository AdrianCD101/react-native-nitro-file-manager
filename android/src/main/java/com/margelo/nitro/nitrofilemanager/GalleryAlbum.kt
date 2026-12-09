package com.margelo.nitro.nitrofilemanager

import android.os.Environment

/**
 * The album `Gallery.save` writes into: one folder below Pictures/ for images and videos alike,
 * so gallery apps show both as one album. MediaStore allows video rows there.
 */
internal object GalleryAlbum {
  /** The MediaStore relative path for [album], after the same one-folder-name check JS made. */
  fun relativePath(album: String): String {
    PublishName.validateComponent(album, "Gallery album", PublishName.FOLDER_BYTE_LIMIT)
    return "${Environment.DIRECTORY_PICTURES}/$album/"
  }
}
