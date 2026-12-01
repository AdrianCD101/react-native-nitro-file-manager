package com.margelo.nitro.nitrofilemanager

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Receives the Cancel action of a background upload's notification. The job service registers
 * it while it exists, and the notification exists only while a job runs, so a press always
 * finds it.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal class BackgroundUploadCancelReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(BackgroundUploadNotification.EXTRA_ID) ?: return
    BackgroundUploads.cancelFromNotification(id)
  }
}
