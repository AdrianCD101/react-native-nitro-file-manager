package com.margelo.nitro.nitrofilemanager

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import androidx.annotation.RequiresApi
import com.nitrofilemanager.R

/**
 * The notification a user-initiated data transfer job must show: one channel for the library,
 * the destination file's name as the title, progress and a Cancel action. Its fixed words are
 * string resources an app overrides to translate them. The small icon is the app's
 * `nitro_file_manager_download_icon` drawable when it defines one, else the system download
 * glyph. An app that may not post notifications shows nothing.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal object BackgroundDownloadNotification {
  const val ACTION_CANCEL = "com.margelo.nitro.nitrofilemanager.action.CANCEL_BACKGROUND_DOWNLOAD"
  const val EXTRA_ID = "id"
  private const val CHANNEL_ID = "nitro_file_manager_background_downloads"
  private const val ICON_NAME = "nitro_file_manager_download_icon"

  /** A job has no notification tag, so its id sits in a range an app is unlikely to use. */
  private const val ID_BASE = 0x4e460000

  fun id(jobId: Int): Int = ID_BASE + (jobId and 0xffff)

  /** The broadcast the Cancel action sends, to this app only. */
  fun cancelIntent(context: Context, downloadId: String): Intent =
    Intent(ACTION_CANCEL).setPackage(context.packageName).putExtra(EXTRA_ID, downloadId)

  /** [description] is the caller's line under the title; without it the notification shows none. */
  fun build(
    context: Context, downloadId: String, jobId: Int, title: String?, description: String?, progress: ByteProgress?,
  ): Notification {
    ensureChannel(context)
    val cancel = PendingIntent.getBroadcast(
      context,
      jobId,
      cancelIntent(context, downloadId),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val cancelLabel = context.getString(R.string.nitro_file_manager_download_cancel)
    val builder = Notification.Builder(context, CHANNEL_ID)
      .setSmallIcon(smallIcon(context))
      .setContentTitle(title ?: context.getString(R.string.nitro_file_manager_download_fallback_title))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_PROGRESS)
      .addAction(Notification.Action.Builder(null as Icon?, cancelLabel, cancel).build())
    if (description != null) builder.setContentText(description)
    val total = progress?.totalBytes
    if (progress != null && total != null && total > 0) {
      builder.setProgress(100, (progress.bytesDone * 100 / total).toInt().coerceIn(0, 100), false)
    } else {
      builder.setProgress(0, 0, true)
    }
    return builder.build()
  }

  private fun smallIcon(context: Context): Int {
    val custom = context.resources.getIdentifier(ICON_NAME, "drawable", context.packageName)
    return if (custom != 0) custom else android.R.drawable.stat_sys_download
  }

  private fun ensureChannel(context: Context) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      context.getString(R.string.nitro_file_manager_download_channel_name),
      NotificationManager.IMPORTANCE_LOW,
    )
    channel.description = context.getString(R.string.nitro_file_manager_download_channel_description)
    manager.createNotificationChannel(channel)
  }
}
