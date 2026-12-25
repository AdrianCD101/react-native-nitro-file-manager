package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.readExif

/** Null unless the file records both coordinates with their hemispheres. */
internal fun CaptureLocation.Companion.read(file: UnifiedFile): CaptureLocation? {
  val (latitude, longitude) = file.readExif().latLong ?: return null
  return CaptureLocation(latitude, longitude)
}
