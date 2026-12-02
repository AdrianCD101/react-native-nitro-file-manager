package com.margelo.nitro.nitrofilemanager

import android.app.job.JobScheduler
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * The error for a user-initiated data transfer job that `JobScheduler.schedule` refused with
 * `RESULT_FAILURE` after [AppForeground] let the start through. For these jobs (not persisted,
 * not expedited, scheduled by the app itself) the platform refuses in two cases
 * (`JobSchedulerService.validateJob`, Android 14 to 16): the app may not run user-initiated jobs,
 * because the `RUN_USER_INITIATED_JOBS` app op is denied, or the app is not in a state to
 * schedule one, being neither the top app nor holding a background-start privilege. Only the
 * second is the app not being the foreground app; waiting for `AppState` `active` never clears
 * the first, which `JobScheduler.canRunUserInitiatedJobs` reports.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal object UserInitiatedJobRefusal {
  /** The refusal of the job of a [transfer], such as "download", by [scheduler]. */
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
