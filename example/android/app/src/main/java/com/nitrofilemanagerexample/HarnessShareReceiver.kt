package com.nitrofilemanagerexample

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Test-only recipient for the on-device Harness (N1). It has no UI and no intent filter, so it
 * never appears in a real chooser; `SharingTestHooks.scriptNextShareTarget` starts it directly
 * with the library's share intent. It records what arrived under `cache/harness-received/`
 * (see [HarnessShareRecorder]) and finishes, unless the control file asks it to wait.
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
