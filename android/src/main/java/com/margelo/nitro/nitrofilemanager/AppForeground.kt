package com.margelo.nitro.nitrofilemanager

import com.facebook.react.common.LifecycleState
import com.margelo.nitro.NitroModules

/** Android schedules user-initiated jobs only for a visible app; foreground follows ADR-0002. */
internal object AppForeground {
  val isForeground: Boolean
    get() {
      if (BackgroundDownloadSeams.backgroundSimulated) return false
      return NitroModules.applicationContext?.lifecycleState == LifecycleState.RESUMED
    }

  fun require() {
    if (!isForeground) {
      throw FileSystemException(FileSystemErrorCode.NOT_FOREGROUND, "The app must be in the foreground; wait for AppState 'active'")
    }
  }
}
