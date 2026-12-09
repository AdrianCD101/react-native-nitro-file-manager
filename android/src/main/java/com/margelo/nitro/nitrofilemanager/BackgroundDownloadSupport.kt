package com.margelo.nitro.nitrofilemanager

import android.os.Build
import androidx.annotation.ChecksSdkIntAtLeast

/**
 * The one check for background downloads: they run as user-initiated data transfer jobs, which
 * exist from API 34 (ADR-0032). The test seam flips this same check, so a device reported as
 * unsupported takes the path a device below API 34 takes.
 */
internal object BackgroundDownloadSupport {
  /** Whether the platform has the job API at all, whatever a test reports. */
  @get:ChecksSdkIntAtLeast(api = Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  val hasJobs: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE

  val isSupported: Boolean get() = hasJobs && !BackgroundDownloadSeams.unsupported

  /** `unsupported` on a device that cannot run background downloads. */
  fun require() {
    if (!isSupported) throw unsupported()
  }

  /** The error of a device that cannot run background downloads. */
  fun unsupported() = FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background downloads need Android 14 (API 34) or later")
}
