package com.margelo.nitro.nitrofilemanager

import androidx.exifinterface.media.ExifInterface
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleInputStream
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** A file ExifInterface cannot parse records no tags; a missing file still throws `notFound`. */
internal fun CaptureDateTags.Companion.read(file: UnifiedFile): CaptureDateTags {
  val exif = FileHandleInputStream(file.openSequentialRead()).use { ExifInterface(it) }
  return CaptureDateTags(
    exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL),
    exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL),
  )
}
