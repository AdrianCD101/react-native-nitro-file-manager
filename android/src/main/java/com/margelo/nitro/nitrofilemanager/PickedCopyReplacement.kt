package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.SAFDocumentFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.util.UUID

/** Provider renames cannot replace: delete and install only after committing. */
internal object PickedCopyReplacement {
  fun copy(source: UnifiedFile, destination: SAFDocumentFile, isDirectory: Boolean, steps: RequestSteps, cleanup: CopyCleanup) {
    steps.readControl.beforeRead()
    // Validate the original destination's kind before writing staging.
    if (isDirectory) destination.directoryMetadata() else destination.fileMetadata()
    val staged = destination.sibling(".nfm-copy-${UUID.randomUUID()}", isDirectory) as SAFDocumentFile
    cleanup.setDestination(staged)
    source.copyTo(staged, isDirectory, overwrite = false, steps.copyControl(isDirectory, cleanup::didCreate))
    if (!destination.canInstallCopy(staged)) {
      if (isDirectory) staged.removeDirectory(idempotent = false) else staged.removeFile(idempotent = false)
      // This is the same in-place exception as a bare picked document: never delete it on failure.
      cleanup.disarm()
      // Progress already counted these bytes in the temporary copy, so the rewrite only checks for a stop.
      source.copyTo(destination, isDirectory, overwrite = true, steps.rewriteControl(cleanup::didCreate))
      return
    }
    steps.commit()
    destination.installCopy(staged, isDirectory, cleanup::disarm)
  }
}
