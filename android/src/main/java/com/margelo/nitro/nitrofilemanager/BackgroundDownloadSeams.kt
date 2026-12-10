package com.margelo.nitro.nitrofilemanager

/** Test-only overrides for background downloads, set through `NetworkTestHooks`. */
internal object BackgroundDownloadSeams {
  @Volatile var unsupported = false

  @Volatile var backgroundSimulated = false

  /** Shared by downloads and uploads. */
  @Volatile var userInitiatedJobsDenied = false

  fun reset() {
    unsupported = false
    backgroundSimulated = false
    userInitiatedJobsDenied = false
  }
}
