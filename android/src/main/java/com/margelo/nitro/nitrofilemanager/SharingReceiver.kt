package com.margelo.nitro.nitrofilemanager

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.annotation.Keep

/** Explicit, non-exported PendingIntent target. The system's callback is a handoff
 * notification, including newer chooser actions; it is not recipient success. */
@Keep
class SharingReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != ACTION) return
    val token = intent.data?.lastPathSegment ?: return
    SharingSession.selected(token, chosenComponent(intent)?.flattenToShortString())
  }

  @Suppress("DEPRECATION")
  private fun chosenComponent(intent: Intent): ComponentName? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT, ComponentName::class.java)
    else intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT)

  companion object { const val ACTION = "com.margelo.nitro.filemanager.SHARE_SELECTED" }
}
