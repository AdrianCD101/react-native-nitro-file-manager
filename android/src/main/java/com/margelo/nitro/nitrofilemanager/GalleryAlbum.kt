package com.margelo.nitro.nitrofilemanager

import android.os.Environment

/**
 * One folder below Pictures/ for images and videos alike, so gallery apps show one album.
 * MediaStore allows video rows there.
 */
internal object GalleryAlbum {
  /** Repeats the one-folder-name check JS made. */
  fun relativePath(album: String): String {
    PublishName.validateComponent(album, "Gallery album", PublishName.FOLDER_BYTE_LIMIT)
    return "${Environment.DIRECTORY_PICTURES}/$album/"
  }
}
