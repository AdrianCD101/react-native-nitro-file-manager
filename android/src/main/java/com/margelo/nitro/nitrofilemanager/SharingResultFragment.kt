@file:Suppress("DEPRECATION")

package com.margelo.nitro.nitrofilemanager

import android.app.Activity
import android.app.Fragment
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewTreeObserver
import androidx.annotation.Keep

/** Headless platform Fragment, like [PickerResultFragment]: no manifest entry, new dependency,
 * or FragmentActivity requirement, so it attaches to any React Activity host. The AndroidX
 * Activity Result API needs a ComponentActivity, which a library cannot assume.
 * Retained routing identity survives Activity recreation. Recipient results may
 * arrive much later, so request IDs are never reused and focus/lifecycle, not a
 * transferred activity result, determines when this host can present again. */
@Keep
@Suppress("OVERRIDE_DEPRECATION")
class SharingResultFragment : Fragment(), ViewTreeObserver.OnWindowFocusChangeListener {
  private var token: String? = null
  private var code = 0
  private var departed = false
  private var observedView: View? = null
  internal val awaitingResult: Boolean get() = token != null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    retainInstance = true
    token = savedInstanceState?.getString("shareToken")
    code = savedInstanceState?.getInt("shareCode") ?: 0
    departed = savedInstanceState?.getBoolean("shareDeparted") ?: false
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString("shareToken", token)
    outState.putInt("shareCode", code)
    outState.putBoolean("shareDeparted", departed)
  }

  internal fun present(intent: Intent, requestCode: Int, requestToken: String) {
    check(token == null)
    token = requestToken
    code = requestCode
    departed = false
    try { startActivityForResult(intent, requestCode) }
    catch (error: Throwable) { token = null; throw error }
  }

  override fun onPause() {
    if (token != null) departed = true
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    observeFocus()
    releaseIfReturned()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    if (hasFocus) releaseIfReturned()
  }

  /** The chooser finishes with `RESULT_CANCELED` whether the user picked a target or
   * swiped it away, so the result code says nothing about the outcome. Handoff is the
   * selection broadcast; anything else settles as a dismissal once focus returns. */
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (token == null || code != requestCode) return
    releaseIfReturned()
  }

  private fun releaseIfReturned() {
    val current = token ?: return
    if (!departed || !isResumed || activity?.hasWindowFocus() != true) return
    token = null
    departed = false
    SharingSession.returned(current)
  }

  private fun observeFocus() {
    val view = activity?.window?.decorView
    if (observedView === view) return
    removeFocusObserver()
    observedView = view
    view?.viewTreeObserver?.addOnWindowFocusChangeListener(this)
  }

  private fun removeFocusObserver() {
    observedView?.viewTreeObserver?.takeIf { it.isAlive }?.removeOnWindowFocusChangeListener(this)
    observedView = null
  }

  override fun onDetach() { removeFocusObserver(); super.onDetach() }

  override fun onDestroy() {
    token?.let { SharingSession.destroyed(it) }
    token = null
    removeFocusObserver()
    super.onDestroy()
  }

  companion object {
    private const val TAG = "com.margelo.nitro.filemanager.sharing.results.v1"

    internal fun forActivity(activity: Activity): SharingResultFragment {
      val manager = activity.fragmentManager
      if (activity.isFinishing || activity.isDestroyed || (Build.VERSION.SDK_INT >= 26 && manager.isStateSaved)) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The Activity must be resumed to share")
      }
      val existing = manager.findFragmentByTag(TAG)
      if (existing is SharingResultFragment) return existing
      val fragment = SharingResultFragment()
      manager.beginTransaction().add(fragment, TAG).commit()
      manager.executePendingTransactions()
      return fragment
    }
  }
}
