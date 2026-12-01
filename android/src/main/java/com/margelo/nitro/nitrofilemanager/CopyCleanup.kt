package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.ContentProviderFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile

/** Tracks destination ownership until the request commits or removes its partial output. */
internal class CopyCleanup(private val isDirectory: Boolean) {
  private var destination: UnifiedFile? = null
  private var created = false
  private val failCleanup = CopyCleanupFaultSeam.take()

  fun setDestination(destination: UnifiedFile) { this.destination = destination }
  fun didCreate() { created = true }
  /**
   * The copy must survive once its original has been removed or is overwritten in place, and once
   * a move commits, even if removing the move's source then fails.
   */
  fun disarm() { destination = null }

  fun removingCopy(error: Throwable): Throwable {
    val target = destination ?: return error
    val backend = (target as? AccessLeasedFile)?.delegate ?: target
    // A bare picked document belongs to the caller, even after an in-place write.
    if (!created || backend is ContentProviderFile) return error
    try {
      if (failCleanup) throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Injected copy cleanup failure")
      if (isDirectory) target.removeDirectory(idempotent = true) else target.removeFile(idempotent = true)
      return error
    } catch (cleanup: Throwable) {
      return FileSystemException.convert(error).appendingCleanupFailure(cleanup, "copy cleanup failed")
    }
  }
}
