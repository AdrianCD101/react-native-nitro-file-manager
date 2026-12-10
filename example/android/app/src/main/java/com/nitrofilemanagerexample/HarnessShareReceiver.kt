package com.nitrofilemanagerexample

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Has no intent filter, so it never appears in a real chooser:
 * `SharingTestHooks.scriptNextShareTarget` starts it directly (N1).
 */
class HarnessShareReceiver : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val received = Intent(intent)
    val context = applicationContext
    // Reading streams may block on the provider; keep the main thread free.
    Thread({ HarnessShareRecorder.handle(context, received) { runOnUiThread { finish() } } }, "harness-share-receiver").start()
  }
}
