package com.margelo.nitro.nitrofilemanager

/**
 * User-initiated data transfer jobs exist from API 34 (ADR-0036). The test seam flips this same
 * check, so a device reported unsupported takes the below-34 path.
 */
internal object BackgroundUploadSupport {
  val isSupported: Boolean get() = BackgroundDownloadSupport.hasJobs && !BackgroundUploadSeams.unsupported

  fun require() {
    if (!isSupported) throw unsupported()
  }

  fun unsupported() = FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background uploads need Android 14 (API 34) or later")
}
