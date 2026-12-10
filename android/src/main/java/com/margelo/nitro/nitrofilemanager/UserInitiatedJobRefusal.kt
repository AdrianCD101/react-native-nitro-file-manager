package com.margelo.nitro.nitrofilemanager

import android.app.job.JobScheduler
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * `JobScheduler` refuses if the `RUN_USER_INITIATED_JOBS` app op is denied or the app is not top
 * (Android 14 to 16). Waiting for `AppState` `active` never clears the first.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal object UserInitiatedJobRefusal {
  fun of(scheduler: JobScheduler, transfer: String): FileSystemException {
    // Test seam: a denied app op, as the system reports it.
    if (BackgroundDownloadSeams.userInitiatedJobsDenied || !scheduler.canRunUserInitiatedJobs()) {
      return FileSystemException(
        FileSystemErrorCode.PERMISSION_DENIED,
        "The system does not let this app run user-initiated jobs (RUN_USER_INITIATED_JOBS), so the $transfer cannot start",
      )
    }
    return FileSystemException(FileSystemErrorCode.NOT_FOREGROUND, "The system refused the $transfer's job; the app must be visible")
  }
}
