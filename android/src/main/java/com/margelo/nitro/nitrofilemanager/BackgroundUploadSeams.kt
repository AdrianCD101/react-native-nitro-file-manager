package com.margelo.nitro.nitrofilemanager

/**
 * Test-only overrides for background uploads, set through `NetworkTestHooks`. The simulated
 * background app is shared with downloads, in [BackgroundDownloadSeams].
 */
internal object BackgroundUploadSeams {
  /** Report this device as one without background uploads, as one below API 34 is. */
  @Volatile var unsupported = false

  /** Ends the upload override and the shared simulated background app and job denial. */
  fun reset() {
    unsupported = false
    BackgroundDownloadSeams.backgroundSimulated = false
    BackgroundDownloadSeams.userInitiatedJobsDenied = false
  }
}
