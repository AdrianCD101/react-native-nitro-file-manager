package com.margelo.nitro.nitrofilemanager

/** Test-only overrides for background downloads, set through `NetworkTestHooks`. */
internal object BackgroundDownloadSeams {
  /** Report this device as one without background downloads, as one below API 34 is. */
  @Volatile var unsupported = false

  /** Behave as if the app were not the foreground app. */
  @Volatile var backgroundSimulated = false

  /** Behave as if the system denied this app user-initiated jobs, for downloads and uploads. */
  @Volatile var userInitiatedJobsDenied = false

  fun reset() {
    unsupported = false
    backgroundSimulated = false
    userInitiatedJobsDenied = false
  }
}
