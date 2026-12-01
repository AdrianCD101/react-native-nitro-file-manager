package com.margelo.nitro.nitrofilemanager

import android.system.Os
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.util.UUID

/** Copies beside the destination, keeping the old entry untouched until commit. */
internal object CopyReplacement {
  fun copy(source: UnifiedFile, destination: JavaFile, isDirectory: Boolean, steps: RequestSteps, cleanup: CopyCleanup) {
    steps.readControl.beforeRead()
    val existed = if (isDirectory) destination.directoryMetadata() != null else destination.fileMetadata() != null
    val staged = destination.sibling(".nfm-copy-${UUID.randomUUID()}", isDirectory) as JavaFile
    cleanup.setDestination(staged)
    source.copyTo(staged, isDirectory, overwrite = false, steps.copyControl(isDirectory, cleanup::didCreate))
    steps.commit()
    replace(staged, destination, isDirectory, existed)
  }

  /** Moving the old tree aside allows rollback if installing the new tree fails. */
  private fun replace(staged: JavaFile, destination: JavaFile, isDirectory: Boolean, existed: Boolean) {
    if (!isDirectory || !existed) {
      JavaFileIO.io("Replace copy") { Os.rename(staged.location.path, destination.location.path) }
      return
    }
    val old = destination.sibling(".nfm-copy-old-${UUID.randomUUID()}", true) as JavaFile
    JavaFileIO.io("Move old copy aside") { Os.rename(destination.location.path, old.location.path) }
    try {
      JavaFileIO.io("Replace copy") { Os.rename(staged.location.path, destination.location.path) }
    } catch (error: Throwable) {
      try {
        JavaFileIO.io("Restore old copy") { Os.rename(old.location.path, destination.location.path) }
      } catch (rollback: Throwable) {
        throw FileSystemException.convert(error).appendingCleanupFailure(rollback, "copy rollback failed")
      }
      throw error
    }
    // The new tree belongs to the caller even when the old tree cannot be removed.
    try { old.removeDirectory(idempotent = true) } catch (_: Throwable) { }
  }
}
