package com.margelo.nitro.nitrofilemanager

import com.facebook.react.common.LifecycleState
import com.margelo.nitro.NitroModules

/**
 * The foreground check the picker makes before it starts a chooser: the app must be the
 * foreground app, which on Android means its React host Activity is resumed (ADR-0002). Sharing
 * checks more, in [SharingPresentationHost]. Main-only.
 */
internal object SystemScreenForeground {
  /** `notForeground` while the app is not the foreground app. */
  fun require() {
    val context = NitroModules.applicationContext
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "The application context is unavailable")
    // Test seam: a simulated background leaves the host paused, as a real one does.
    if (SharingTestSeams.backgroundSimulated || context.lifecycleState != LifecycleState.RESUMED) {
      throw FileSystemException(FileSystemErrorCode.NOT_FOREGROUND, "The app must be in the foreground; wait for AppState 'active'")
    }
  }
}
