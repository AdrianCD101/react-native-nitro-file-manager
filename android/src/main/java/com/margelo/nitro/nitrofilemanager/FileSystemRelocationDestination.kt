package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * [takenAsMissing] marks a Directory that read as missing and became the exact destination: a
 * request may create it but never replace it.
 */
internal data class FileSystemRelocationDestination(val file: UnifiedFile, val takenAsMissing: Boolean) {
  fun overwrite(requested: Boolean): Boolean = requested && !takenAsMissing
}
