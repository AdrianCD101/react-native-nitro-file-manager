package com.margelo.nitro.nitrofilemanager.unifiedfile

import androidx.exifinterface.media.ExifInterface

/** A file ExifInterface cannot parse has no attributes; a missing file still throws `notFound`. */
internal fun UnifiedFile.readExif(): ExifInterface =
  FileHandleInputStream(openSequentialRead()).use { ExifInterface(it) }
