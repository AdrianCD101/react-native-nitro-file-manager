package com.margelo.nitro.nitrofilemanager

import android.app.job.JobParameters
import android.app.job.JobService
import android.content.Context
import android.content.IntentFilter
import android.os.Build
import androidx.annotation.RequiresApi
import com.margelo.nitro.JNIOnLoad
import java.util.concurrent.ConcurrentHashMap

/**
 * The one merged job service, for downloads (ADR-0032) and uploads (ADR-0036), told apart by
 * JobScheduler namespace. It may start in a process with no React runtime; never below API 34.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
class BackgroundDownloadJobService : JobService() {
  private val cancelReceiver = BackgroundDownloadCancelReceiver()
  private val uploadCancelReceiver = BackgroundUploadCancelReceiver()
  private val jobs = ConcurrentHashMap<Int, BackgroundDownloadJob>()
  /** Keyed by ids counted in the upload namespace, apart from downloads'. */
  private val uploadJobs = ConcurrentHashMap<Int, BackgroundUploadJob>()

  override fun onCreate() {
    super.onCreate()
    ApplicationContext.adopt(applicationContext)
    // Only a React runtime loads Nitro's native library, and this process may have none. The
    // transfer writes through Nitro's ArrayBuffer, which needs it.
    JNIOnLoad.initializeNativeNitro()
    registerReceiver(cancelReceiver, IntentFilter(BackgroundDownloadNotification.ACTION_CANCEL), Context.RECEIVER_NOT_EXPORTED)
    registerReceiver(uploadCancelReceiver, IntentFilter(BackgroundUploadNotification.ACTION_CANCEL), Context.RECEIVER_NOT_EXPORTED)
  }

  override fun onDestroy() {
    unregisterReceiver(cancelReceiver)
    unregisterReceiver(uploadCancelReceiver)
    super.onDestroy()
  }

  override fun onStartJob(params: JobParameters): Boolean {
    if (params.jobNamespace == BackgroundUploadJobs.NAMESPACE) return startUpload(params)
    val id = params.extras.getString(BackgroundDownloadJobs.EXTRA_ID) ?: return false
    val job = BackgroundDownloadJob(this, params, id, TransferNotificationText.from(params.extras))
    jobs[params.jobId] = job
    job.showStarted()
    BackgroundDownloads.runJob(job)
    return true
  }

  /** Not an error: the record and partial file stay, and the system runs the job again. */
  override fun onStopJob(params: JobParameters): Boolean {
    if (params.jobNamespace == BackgroundUploadJobs.NAMESPACE) {
      uploadJobs.remove(params.jobId)?.stop()
    } else {
      jobs.remove(params.jobId)?.stop()
    }
    return true
  }

  /** The system calls no `onStopJob` after `jobFinished`, so the job is forgotten here. */
  internal fun finishDownload(job: BackgroundDownloadJob, params: JobParameters, reschedule: Boolean) {
    jobs.remove(params.jobId, job)
    jobFinished(params, reschedule)
  }

  internal fun finishUpload(job: BackgroundUploadJob, params: JobParameters, reschedule: Boolean) {
    uploadJobs.remove(params.jobId, job)
    jobFinished(params, reschedule)
  }

  private fun startUpload(params: JobParameters): Boolean {
    val id = params.extras.getString(BackgroundUploadJobs.EXTRA_ID) ?: return false
    val job = BackgroundUploadJob(this, params, id, TransferNotificationText.from(params.extras))
    uploadJobs[params.jobId] = job
    job.showStarted()
    BackgroundUploads.runJob(job)
    return true
  }
}
