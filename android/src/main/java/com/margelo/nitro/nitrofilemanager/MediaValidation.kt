package com.margelo.nitro.nitrofilemanager

import android.graphics.BitmapFactory
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.FileDescriptor
import java.io.IOException

/**
 * Header-level media validation of the pending MediaStore row, so "saved" means the same on both
 * platforms: iOS Photos rejects undecodable bytes natively, MediaStore accepts anything.
 *
 * Images: `BitmapFactory` bounds decode (no pixel allocation). Video: `MediaExtractor` must find a
 * `video/` track. Both read the row's own descriptor, a regular seekable file, which is why the
 * source itself only ever needs a sequential read (pipe-served providers save like any
 * other). This checks the container, not every frame.
 */
internal object MediaValidation {
  fun requireDecodable(descriptor: FileDescriptor, mime: String) {
    if (mime.startsWith("image/", ignoreCase = true)) requireImage(descriptor) else requireVideo(descriptor)
  }

  private fun requireImage(descriptor: FileDescriptor) {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFileDescriptor(descriptor, null, options)
    if (options.outWidth <= 0 || options.outHeight <= 0) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Gallery.save: the image bytes are not decodable")
    }
  }

  private fun requireVideo(descriptor: FileDescriptor) {
    val extractor = MediaExtractor()
    try {
      try {
        extractor.setDataSource(descriptor)
      } catch (error: IOException) {
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Gallery.save: the video container is not readable", error)
      } catch (error: IllegalArgumentException) {
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Gallery.save: the video container is not readable", error)
      }
      val hasVideoTrack = (0 until extractor.trackCount).any { index ->
        extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true
      }
      if (!hasVideoTrack) {
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Gallery.save: the video has no decodable video track")
      }
    } finally {
      extractor.release()
    }
  }
}
