package com.margelo.nitro.nitrofilemanager

import android.os.Build
import androidx.annotation.ChecksSdkIntAtLeast

/**
 * User-initiated data transfer jobs exist from API 34 (ADR-0032). The test seam flips this same
 * check, so a device reported unsupported takes the below-34 path.
 */
internal object BackgroundDownloadSupport {
  /** Whether the platform has the job API at all, whatever a test reports. */
  @get:ChecksSdkIntAtLeast(api = Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  val hasJobs: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE

  val isSupported: Boolean get() = hasJobs && !BackgroundDownloadSeams.unsupported

  fun require() {
    if (!isSupported) throw unsupported()
  }

  fun unsupported() = FileSystemException(FileSystemErrorCode.UNSUPPORTED, "Background downloads need Android 14 (API 34) or later")
}
