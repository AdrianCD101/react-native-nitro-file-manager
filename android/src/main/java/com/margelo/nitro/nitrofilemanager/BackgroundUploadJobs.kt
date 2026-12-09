package com.margelo.nitro.nitrofilemanager

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import androidx.annotation.RequiresApi

/**
 * The user-initiated data transfer jobs behind background uploads. They run in the job service
 * of background downloads, the one service the library merges, in a JobScheduler namespace of
 * their own, so their ids never meet a download's or the app's. Every API 34 call of the
 * scheduler for uploads is here, behind [BackgroundDownloadSupport.hasJobs]. Jobs are not
 * persisted: that needs a boot permission the library does not merge.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal object BackgroundUploadJobs {
  const val NAMESPACE = "nitro-file-manager.background-uploads"
  const val EXTRA_ID = "id"

  private fun scheduler(): JobScheduler {
    val context = ApplicationContext.application()
    val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
    return scheduler.forNamespace(NAMESPACE)
  }

  /** Schedules the job of [record]. False when the system refuses it; [refusal] says why. */
  fun schedule(record: StoredBackgroundUpload): Boolean {
    // Test seam: refused, as the system refuses a job while the app op is denied.
    if (BackgroundDownloadSeams.userInitiatedJobsDenied) return false
    val context = ApplicationContext.application()
    val extras = PersistableBundle()
    extras.putString(EXTRA_ID, record.id)
    TransferNotificationText(record.notificationTitle, record.notificationDescription, record.fileName).putInto(extras)
    val network = if (record.allowMetered) JobInfo.NETWORK_TYPE_ANY else JobInfo.NETWORK_TYPE_UNMETERED
    val job = JobInfo.Builder(record.jobId, ComponentName(context, BackgroundDownloadJobService::class.java))
      .setUserInitiated(true)
      .setRequiredNetworkType(network)
      .setExtras(extras)
      .build()
    return scheduler().schedule(job) == JobScheduler.RESULT_SUCCESS
  }

  /** The error for a job that [schedule] could not schedule. */
  fun refusal(): FileSystemException = UserInitiatedJobRefusal.of(scheduler(), "upload")

  /** Whether the system still holds the job, waiting or running. */
  fun isScheduled(jobId: Int): Boolean = scheduler().getPendingJob(jobId) != null

  fun cancel(jobId: Int) = scheduler().cancel(jobId)
}
