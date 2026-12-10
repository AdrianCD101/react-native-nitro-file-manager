package com.margelo.nitro.nitrofilemanager

import android.app.Notification
import android.app.NotificationManager
import android.os.Bundle

internal object TransferNotificationInspector {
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

  private fun percentOf(extras: Bundle): Double? {
    val max = extras.getInt(Notification.EXTRA_PROGRESS_MAX)
    if (max <= 0 || extras.getBoolean(Notification.EXTRA_PROGRESS_INDETERMINATE)) return null
    return extras.getInt(Notification.EXTRA_PROGRESS) * 100.0 / max
  }
}
