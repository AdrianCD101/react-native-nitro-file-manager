package com.margelo.nitro.nitrofilemanager

import android.app.Activity
import android.app.Application
import android.os.Bundle
import com.facebook.react.common.LifecycleState
import com.margelo.nitro.NitroModules
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.launch

/** The app's move to the background, as sharing sees it. The Activity lifecycle and
 * `SharingTestHooks.simulateBackground()` both enter through [enteredBackground], so a Harness
 * case drives the same native path as a real Home press. The app is in the background once
 * its last started Activity stops other than for a configuration change, which is how
 * `ProcessLifecycleOwner` defines it, without its delay or the extra dependency. Registration
 * is thread-safe; the callbacks and the started set are main-only. */
internal object SharingHostLifecycle : Application.ActivityLifecycleCallbacks {
  private val registered = AtomicBoolean(false)
  private val started: MutableSet<Activity> = Collections.newSetFromMap(WeakHashMap())

  /** Registers the callbacks. Call before relying on a background event. The resumed React
   * host is seeded on main, because it started before the callbacks existed. */
  fun observe() {
    if (registered.get()) return
    val application = ApplicationContext.application() as? Application
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "The Application is unavailable")
    if (!registered.compareAndSet(false, true)) return
    application.registerActivityLifecycleCallbacks(this)
    SharingDispatcher.main.launch {
      val context = NitroModules.applicationContext ?: return@launch
      val host = context.currentActivity ?: return@launch
      if (context.lifecycleState == LifecycleState.RESUMED) started.add(host)
    }
  }

  /** Main-only. Starts a simulated background and, unless one was already in effect, runs
   * the background observers. */
  fun simulateBackground() {
    observe()
    if (SharingTestSeams.beginSimulatedBackground()) enteredBackground()
  }

  /** Main-only. Ends a simulated background. */
  fun simulateForeground() {
    SharingTestSeams.endSimulatedBackground()
  }

  override fun onActivityStarted(activity: Activity) {
    started.add(activity)
  }

  override fun onActivityStopped(activity: Activity) {
    started.remove(activity)
    if (started.isEmpty() && !activity.isChangingConfigurations) enteredBackground()
  }

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
  override fun onActivityResumed(activity: Activity) = Unit
  override fun onActivityPaused(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
  override fun onActivityDestroyed(activity: Activity) = Unit

  /** Main-only: the app went to the background, really or simulated. */
  private fun enteredBackground() = SharingTestSeams.appEnteredBackground()
}
