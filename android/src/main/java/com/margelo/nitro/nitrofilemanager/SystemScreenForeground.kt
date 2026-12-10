package com.margelo.nitro.nitrofilemanager

import com.facebook.react.common.LifecycleState
import com.margelo.nitro.NitroModules

/** Main-only. Foreground means the React host Activity is resumed (ADR-0002). */
internal object SystemScreenForeground {
  fun require() {
    val context = NitroModules.applicationContext
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "The application context is unavailable")
    // Test seam: a simulated background leaves the host paused, as a real one does.
    if (SharingTestSeams.backgroundSimulated || context.lifecycleState != LifecycleState.RESUMED) {
      throw FileSystemException(FileSystemErrorCode.NOT_FOREGROUND, "The app must be in the foreground; wait for AppState 'active'")
    }
  }
}
