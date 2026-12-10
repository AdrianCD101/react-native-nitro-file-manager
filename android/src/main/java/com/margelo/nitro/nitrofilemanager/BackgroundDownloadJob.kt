package com.margelo.nitro.nitrofilemanager

import android.app.job.JobParameters
import android.app.job.JobService
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import androidx.annotation.RequiresApi

@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal class BackgroundDownloadJob(
  private val service: BackgroundDownloadJobService,
  private val parameters: JobParameters,
  val downloadId: String,
  private val text: TransferNotificationText,
) {
  @Volatile private var interrupt: (() -> Unit)? = null
  private var lastPercent = -1

  /** True once the system stopped this job; the download stays active and no attempt may follow. */
  @Volatile var isStopped = false
    private set

  fun onStop(action: () -> Unit) {
    interrupt = action
    if (isStopped) action()
  }

  fun stop() {
    isStopped = true
    interrupt?.invoke()
  }

  fun finish(reschedule: Boolean) {
    if (!isStopped) service.finishDownload(this, parameters, reschedule)
  }

  /** A user-initiated job must show its notification before any work. */
  fun showStarted() = post(text.titleFor(latestFileName = null), progress = null)

  fun show(fileName: String?, progress: ByteProgress) {
    val total = progress.totalBytes
    val percent = if (total != null && total > 0) (progress.bytesDone * 100 / total).toInt() else 0
    if (percent == lastPercent) return
    lastPercent = percent
    post(text.titleFor(latestFileName = fileName), progress)
  }

  /** Offline is not a failed attempt: the job reruns once its network constraint is met. */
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
