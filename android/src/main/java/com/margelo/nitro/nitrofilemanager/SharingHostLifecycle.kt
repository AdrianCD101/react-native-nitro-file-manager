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

/**
 * Real and simulated backgrounding share [enteredBackground]: the last started Activity stopped,
 * not for a configuration change, as `ProcessLifecycleOwner` has it. Callbacks are main-only.
 */
internal object SharingHostLifecycle : Application.ActivityLifecycleCallbacks {
  private val registered = AtomicBoolean(false)
  private val started: MutableSet<Activity> = Collections.newSetFromMap(WeakHashMap())

  /** Seeds the resumed React host on main: it started before the callbacks existed. */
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

  /** Main-only. */
  fun simulateBackground() {
    observe()
    if (SharingTestSeams.beginSimulatedBackground()) enteredBackground()
  }

  /** Main-only. */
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

  /** Main-only. */
  private fun enteredBackground() = SharingTestSeams.appEnteredBackground()
}
