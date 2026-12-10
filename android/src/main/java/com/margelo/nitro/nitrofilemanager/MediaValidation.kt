package com.margelo.nitro.nitrofilemanager

import android.graphics.BitmapFactory
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.FileDescriptor
import java.io.IOException

/**
 * MediaStore accepts anything while iOS Photos rejects undecodable bytes, so the pending row's own
 * seekable descriptor is header-checked; the source needs only a sequential read.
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
