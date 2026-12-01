package com.margelo.nitro.nitrofilemanager

import com.facebook.react.common.LifecycleState
import com.margelo.nitro.NitroModules

/**
 * Whether the app is the foreground app: its React host Activity is resumed. Android schedules a
 * user-initiated data transfer job only for a visible app, and a start follows ADR-0002's rule.
 */
internal object AppForeground {
  val isForeground: Boolean
    get() {
      if (BackgroundDownloadSeams.backgroundSimulated) return false
      return NitroModules.applicationContext?.lifecycleState == LifecycleState.RESUMED
    }

  /** `invalidArgument` while the app is not the foreground app. */
  fun require() {
    if (!isForeground) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The app must be in the foreground; wait for AppState 'active'")
    }
  }
}
