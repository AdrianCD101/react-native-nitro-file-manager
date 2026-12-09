package com.margelo.nitro.nitrofilemanager

import android.app.Notification
import android.app.NotificationManager
import android.os.Bundle

/** Test-only readback of a background transfer's posted notification, from the system. */
internal object TransferNotificationInspector {
  /** What this app's posted notification [notificationId] shows; not shown when the system holds none. */
  fun read(notificationId: Int): TransferNotificationInspection {
    val manager = ApplicationContext.application().getSystemService(NotificationManager::class.java)
    val posted = manager.activeNotifications.firstOrNull { it.id == notificationId }
      ?: return TransferNotificationInspection(shown = false, title = null, description = null, percent = null)
    val extras = posted.notification.extras
    return TransferNotificationInspection(
      shown = true,
      title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
      description = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
      percent = percentOf(extras),
    )
  }

  /** The progress bar's position out of 100; null while it is indeterminate or absent. */
  private fun percentOf(extras: Bundle): Double? {
    val max = extras.getInt(Notification.EXTRA_PROGRESS_MAX)
    if (max <= 0 || extras.getBoolean(Notification.EXTRA_PROGRESS_INDETERMINATE)) return null
    return extras.getInt(Notification.EXTRA_PROGRESS) * 100.0 / max
  }
}
