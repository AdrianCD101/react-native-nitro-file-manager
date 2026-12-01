package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * A resolved relocation destination. [takenAsMissing] marks a Directory destination that read as
 * missing and so became the exact destination: a request may create it but never replace it.
 */
internal data class FileSystemRelocationDestination(val file: UnifiedFile, val takenAsMissing: Boolean) {
  /** The overwrite a request applies here: [requested], except onto a destination taken as missing. */
  fun overwrite(requested: Boolean): Boolean = requested && !takenAsMissing
}
