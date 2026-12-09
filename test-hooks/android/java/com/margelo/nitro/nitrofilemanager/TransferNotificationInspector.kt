package com.margelo.nitro.nitrofilemanager

import android.app.Notification
import android.app.NotificationManager

/** Test-only readback of a background transfer's posted notification, from the system. */
internal object TransferNotificationInspector {
  /** What this app's posted notification [notificationId] shows; not shown when the system holds none. */
  fun read(notificationId: Int): TransferNotificationReadback {
    val manager = ApplicationContext.application().getSystemService(NotificationManager::class.java)
    val posted = manager.activeNotifications.firstOrNull { it.id == notificationId }
      ?: return TransferNotificationReadback(shown = false, title = null, text = null)
    val extras = posted.notification.extras
    return TransferNotificationReadback(
      shown = true,
      title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
      text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
    )
  }
}
