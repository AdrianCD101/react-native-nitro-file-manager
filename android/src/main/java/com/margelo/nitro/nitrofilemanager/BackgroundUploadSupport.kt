package com.margelo.nitro.nitrofilemanager

/**
 * The one check for background uploads: they run as user-initiated data transfer jobs, which
 * exist from API 34 (ADR-0036). The test seam flips this same check, so a device reported as
 * unsupported takes the path a device below API 34 takes.
 */
internal object BackgroundUploadSupport {
  val isSupported: Boolean get() = BackgroundDownloadSupport.hasJobs && !BackgroundUploadSeams.unsupported

  /** `unsupported` on a device that cannot run background uploads. */
  fun require() {
    if (!isSupported) throw unsupported()
  }

  /** The error of a device that cannot run background uploads. */
  fun unsupported() = FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background uploads need Android 14 (API 34) or later")
}
