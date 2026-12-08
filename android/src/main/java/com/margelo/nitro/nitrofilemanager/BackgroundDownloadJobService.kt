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
 * The job service of background downloads and uploads: a user-initiated data transfer job per
 * download (ADR-0032) or upload (ADR-0036). It is the one service the library merges, so an
 * upload's job runs here too, told apart by its JobScheduler namespace; a job without the upload
 * namespace is a download's. The system may start it in a process with no React runtime, after it
 * killed the app, so nothing here needs one. The system never creates it below API 34, where no
 * job is ever scheduled.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
class BackgroundDownloadJobService : JobService() {
  private val cancelReceiver = BackgroundDownloadCancelReceiver()
  private val uploadCancelReceiver = BackgroundUploadCancelReceiver()
  private val jobs = ConcurrentHashMap<Int, BackgroundDownloadJob>()
  /** Upload jobs by id; their ids are counted apart from downloads', in their own namespace. */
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

  /** Shows the notification at once, then hands the download to a transfer thread. */
  override fun onStartJob(params: JobParameters): Boolean {
    if (params.jobNamespace == BackgroundUploadJobs.NAMESPACE) return startUpload(params)
    val id = params.extras.getString(BackgroundDownloadJobs.EXTRA_ID) ?: return false
    val job = BackgroundDownloadJob(this, params, id, params.extras.getString(BackgroundDownloadJobs.EXTRA_TITLE))
    jobs[params.jobId] = job
    job.showStarted()
    BackgroundDownloads.runJob(job)
    return true
  }

  /**
   * A stop from outside is not an error: the transfer stops, its partial file and its record
   * stay, and the system is asked to run the job again.
   */
  override fun onStopJob(params: JobParameters): Boolean {
    if (params.jobNamespace == BackgroundUploadJobs.NAMESPACE) {
      uploadJobs.remove(params.jobId)?.stop()
    } else {
      jobs.remove(params.jobId)?.stop()
    }
    return true
  }

  /**
   * Forgets [job], then tells the system its work ended. The system calls no `onStopJob` after
   * that, so without this the service would keep every finished job until it is destroyed.
   */
  internal fun finishDownload(job: BackgroundDownloadJob, params: JobParameters, reschedule: Boolean) {
    jobs.remove(params.jobId, job)
    jobFinished(params, reschedule)
  }

  /** As [finishDownload], for an upload's job. */
  internal fun finishUpload(job: BackgroundUploadJob, params: JobParameters, reschedule: Boolean) {
    uploadJobs.remove(params.jobId, job)
    jobFinished(params, reschedule)
  }

  /** As a download's start: the notification at once, then the upload on a transfer thread. */
  private fun startUpload(params: JobParameters): Boolean {
    val id = params.extras.getString(BackgroundUploadJobs.EXTRA_ID) ?: return false
    val job = BackgroundUploadJob(this, params, id, params.extras.getString(BackgroundUploadJobs.EXTRA_TITLE))
    uploadJobs[params.jobId] = job
    job.showStarted()
    BackgroundUploads.runJob(job)
    return true
  }
}
