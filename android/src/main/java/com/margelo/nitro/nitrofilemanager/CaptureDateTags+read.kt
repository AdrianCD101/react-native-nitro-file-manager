package com.margelo.nitro.nitrofilemanager

import androidx.exifinterface.media.ExifInterface
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.readExif

internal fun CaptureDateTags.Companion.read(file: UnifiedFile): CaptureDateTags {
  val exif = file.readExif()
  return CaptureDateTags(
    exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL),
    exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL),
  )
}
