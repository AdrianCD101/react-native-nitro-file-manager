package com.margelo.nitro.nitrofilemanager

import android.app.Activity
import com.facebook.react.common.LifecycleState
import com.margelo.nitro.NitroModules

/** Main-only preflight, repeated after preparation because the host can change. */
internal object SharingPresentationHost {
  fun require(): Activity {
    val context = NitroModules.applicationContext
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "The application context is unavailable")
    val activity = context.currentActivity
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "A foreground Activity is required for sharing")
    // Test seam: a simulated background leaves the host paused, as a real one does.
    val paused = SharingTestSeams.backgroundSimulated || context.lifecycleState != LifecycleState.RESUMED
    if (paused || activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus()) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The app must be in the foreground; wait for AppState 'active'")
    }
    if (PickerResultFragment.forActivity(activity).awaitingResult) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A picker is already open")
    }
    return activity
  }
}
