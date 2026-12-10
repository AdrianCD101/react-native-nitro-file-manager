package com.margelo.nitro.nitrofilemanager

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.annotation.RequiresApi

/** Registered while the job service exists, and only a running job shows the notification. */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal class BackgroundUploadCancelReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(BackgroundUploadNotification.EXTRA_ID) ?: return
    BackgroundUploads.cancelFromNotification(id)
  }
}
