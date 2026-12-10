package com.margelo.nitro.nitrofilemanager

/** The simulated background app is shared with downloads, in [BackgroundDownloadSeams]. */
internal object BackgroundUploadSeams {
  @Volatile var unsupported = false

  fun reset() {
    unsupported = false
    BackgroundDownloadSeams.backgroundSimulated = false
    BackgroundDownloadSeams.userInitiatedJobsDenied = false
  }
}
