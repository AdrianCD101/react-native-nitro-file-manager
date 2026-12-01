package com.margelo.nitro.nitrofilemanager

import android.app.Activity
import android.app.Fragment
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.annotation.Keep

/** Headless platform Fragment: no manifest entry, new dependency, or FragmentActivity
 * requirement. Retention keeps an outstanding result routed across Activity recreation.
 * This uses the platform Fragment intentionally for arbitrary React Activity hosts. */
@Keep
@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
class PickerResultFragment : Fragment() {
  private var activeCode: Int? = null
  internal val awaitingResult: Boolean get() = activeCode != null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    retainInstance = true
    if (savedInstanceState?.containsKey(ACTIVE_CODE) == true) activeCode = savedInstanceState.getInt(ACTIVE_CODE)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    activeCode?.let { outState.putInt(ACTIVE_CODE, it) }
  }

  internal fun present(intent: Intent, code: Int) {
    check(activeCode == null)
    activeCode = code
    try { startActivityForResult(intent, code) } catch (error: Throwable) {
      activeCode = null
      throw error
    }
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (activeCode != requestCode) return
    activeCode = null
    PickerActivityResults.result(this, requestCode, resultCode, data)
  }

  override fun onDestroy() {
    // Retained fragments do not receive onDestroy for a configuration recreation.
    PickerActivityResults.destroyed(this)
    super.onDestroy()
  }

  companion object {
    private const val TAG = "com.margelo.nitro.filemanager.picker.results.v2"
    private const val ACTIVE_CODE = "activeRequestCode"

    internal fun forActivity(activity: Activity): PickerResultFragment {
      if (activity.isFinishing || activity.isDestroyed) {
        throw FileSystemException(FileSystemErrorCode.CANCELLED, "The picker Activity is closing")
      }
      val manager = activity.fragmentManager
      if (Build.VERSION.SDK_INT >= 26 && manager.isStateSaved) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The Activity must be resumed to present the picker")
      }
      val existing = manager.findFragmentByTag(TAG)
      if (existing is PickerResultFragment) return existing
      val fragment = PickerResultFragment()
      manager.beginTransaction().add(fragment, TAG).commit()
      manager.executePendingTransactions()
      return fragment
    }
  }
}
