package com.margelo.nitro.nitrofilemanager

import android.app.job.JobParameters
import android.app.job.JobService
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * One start of a background download's job, as the system handed it over: where the download
 * shows its notification, learns that the system stopped it, and reports that it is done.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal class BackgroundDownloadJob(
  private val service: BackgroundDownloadJobService,
  private val parameters: JobParameters,
  val downloadId: String,
  /** The notification's title and description, from the job's extras. */
  private val text: TransferNotificationText,
) {
  @Volatile private var interrupt: (() -> Unit)? = null
  private var lastPercent = -1

  /** True once the system stopped this job; the download stays active and no attempt may follow. */
  @Volatile var isStopped = false
    private set

  /** Runs [action] when the system stops the job, and at once when it already has. */
  fun onStop(action: () -> Unit) {
    interrupt = action
    if (isStopped) action()
  }

  /** The system, or a test standing in for it, ended this job from outside. */
  fun stop() {
    isStopped = true
    interrupt?.invoke()
  }

  /** Tells the system the job's work ended; [reschedule] asks it to run the job again. */
  fun finish(reschedule: Boolean) {
    if (!isStopped) service.finishDownload(this, parameters, reschedule)
  }

  /** Shows the notification a user-initiated job must have, before any work. */
  fun showStarted() = post(text.titleFor(latestFileName = null), progress = null)

  /** Updates the notification, at most once per percent. */
  fun show(fileName: String?, progress: ByteProgress) {
    val total = progress.totalBytes
    val percent = if (total != null && total > 0) (progress.bytesDone * 100 / total).toInt() else 0
    if (percent == lastPercent) return
    lastPercent = percent
    post(text.titleFor(latestFileName = fileName), progress)
  }

  /**
   * Whether the device has a network this download may use. Being offline is not a failed
   * attempt: the job ends and the system runs it again when its network constraint is met.
   */
  fun isOnline(allowMetered: Boolean): Boolean {
    val connectivity = service.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val capabilities = connectivity.getNetworkCapabilities(connectivity.activeNetwork) ?: return false
    if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return false
    return allowMetered || !connectivity.isActiveNetworkMetered
  }

  private fun post(title: String?, progress: ByteProgress?) {
    if (isStopped) return
    val notification = BackgroundDownloadNotification.build(
      service, downloadId, parameters.jobId, title = title, description = text.description, progress = progress,
    )
    service.setNotification(
      parameters,
      BackgroundDownloadNotification.id(parameters.jobId),
      notification,
      JobService.JOB_END_NOTIFICATION_POLICY_REMOVE,
    )
  }
}
