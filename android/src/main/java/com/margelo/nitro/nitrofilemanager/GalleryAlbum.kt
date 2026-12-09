package com.margelo.nitro.nitrofilemanager

import android.os.Environment

/**
 * The album `Gallery.save` writes into: one folder below Pictures/ for images and videos alike,
 * so gallery apps show both as one album. MediaStore allows video rows there.
 */
internal object GalleryAlbum {
  /** The MediaStore relative path for [album], after the same one-folder-name check JS made. */
  fun relativePath(album: String): String {
    FileSystemEntryName.validate(album)
    if (album.contains('\\') || album.toByteArray(Charsets.UTF_8).size > PublishName.FOLDER_BYTE_LIMIT) {
      throw FileSystemException(
        FileSystemErrorCode.INVALID_PATH,
        "Gallery album must be one folder name of at most ${PublishName.FOLDER_BYTE_LIMIT} UTF-8 bytes",
      )
    }
    return "${Environment.DIRECTORY_PICTURES}/$album/"
  }
}
