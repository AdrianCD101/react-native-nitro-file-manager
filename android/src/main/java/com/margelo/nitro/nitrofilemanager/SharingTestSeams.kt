package com.margelo.nitro.nitrofilemanager

import java.lang.ref.WeakReference
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/** Process-wide hold read by share preparation at its test stages. Inert until
 * armed by [HybridSharingTestHooks]. There is one hold at a time. The lock guards
 * only the armed values; a parked share suspends on the status flow, never on IO. */
internal object SharingTestSeams {
  private val lock = Any()
  private var armedStage: ShareHoldStage? = null
  private var armedTimeoutMs = 0L
  private val status = MutableStateFlow(idle())
  private var runtime = WeakReference<Any>(null)
  private var releasesOnPresentation = false
  private var releasesOnBackground = false
  private var simulatesBackground = false

  val current: ShareHoldStatus get() = status.value

  val releaseOnNextPresentationArmed: Boolean get() = synchronized(lock) { releasesOnPresentation }

  val releaseOnBackgroundArmed: Boolean get() = synchronized(lock) { releasesOnBackground }

  /** Whether `SharingTestHooks.simulateBackground()` is in effect. Read by
   * [SharingHostLifecycle], set and cleared only through it, [reset] and [attach]. */
  val backgroundSimulated: Boolean get() = synchronized(lock) { simulatesBackground }

  /** The held share continues once the app goes to the background. */
  fun releaseOnBackground() {
    synchronized(lock) {
      if (status.value.state != ShareHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No share is held; releaseHoldOnBackground needs a held share")
      }
      releasesOnBackground = true
    }
  }

  /** Main-only, from [SharingHostLifecycle] when the app went to the background, really or
   * simulated. Fires a pending [releaseOnBackground]. */
  fun appEnteredBackground() {
    synchronized(lock) {
      if (!releasesOnBackground) return
      releasesOnBackground = false
      val value = status.value
      if (value.state != ShareHoldState.HELD) return
      releasesOnPresentation = false
      status.value = ShareHoldStatus(ShareHoldState.RELEASED, value.stage, value.batchId)
    }
  }

  /** Returns whether this call started the simulation. */
  fun beginSimulatedBackground(): Boolean = synchronized(lock) {
    val started = !simulatesBackground
    simulatesBackground = true
    started
  }

  /** Returns whether a simulation was in effect. */
  fun endSimulatedBackground(): Boolean = synchronized(lock) {
    val ended = simulatesBackground
    simulatesBackground = false
    ended
  }

  /** The held share continues once another batch's chooser has been started. */
  fun releaseOnNextPresentation() {
    synchronized(lock) {
      if (status.value.state != ShareHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No share is held; releaseHoldOnNextPresentation needs a held share")
      }
      releasesOnPresentation = true
    }
  }

  /** Worker-only, once [batch]'s chooser was started. Fires a pending
   * [releaseOnNextPresentation] for a share parked on another batch. */
  fun presentationStarted(batch: String) {
    synchronized(lock) {
      val value = status.value
      if (!releasesOnPresentation || value.state != ShareHoldState.HELD || value.batchId == batch) return
      releasesOnPresentation = false
      releasesOnBackground = false
      status.value = ShareHoldStatus(ShareHoldState.RELEASED, value.stage, value.batchId)
    }
  }

  /** Called by every sharing root's constructor with its React context. A hold armed under
   * another (or an already collected) context belongs to a torn-down runtime, whose roots
   * Nitro never disposes on Android, so this is where that runtime's hold is released. The
   * parked worker then sees its runtime inactive and unwinds without presenting. */
  fun attach(context: Any?) {
    synchronized(lock) {
      if (runtime.get() === context) return
      runtime = WeakReference(context)
      armedStage = null
      releasesOnPresentation = false
      releasesOnBackground = false
      simulatesBackground = false
      status.value = idle()
    }
    SharingFaultSeams.reset()
  }

  fun arm(stage: ShareHoldStage, timeoutMs: Long) {
    synchronized(lock) {
      val state = status.value.state
      if (state == ShareHoldState.ARMED || state == ShareHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A share hold is already armed or held; release it first")
      }
      armedStage = stage
      armedTimeoutMs = timeoutMs
      status.value = ShareHoldStatus(ShareHoldState.ARMED, stage, null)
    }
  }

  /** Worker-only. Suspends the calling share when the hold is armed for [stage],
   * until released. Throws `ioError` when the armed timeout passes first. */
  suspend fun pass(stage: ShareHoldStage, batch: String) {
    val timeoutMs = synchronized(lock) {
      if (armedStage != stage) return
      armedStage = null
      status.value = ShareHoldStatus(ShareHoldState.HELD, stage, batch)
      armedTimeoutMs
    }
    val released = withTimeoutOrNull(timeoutMs) { status.first { it.state != ShareHoldState.HELD } }
    if (released != null) return
    val timedOut = synchronized(lock) {
      if (status.value.state != ShareHoldState.HELD) return
      releasesOnPresentation = false
      releasesOnBackground = false
      status.value = ShareHoldStatus(ShareHoldState.TIMED_OUT, stage, batch)
      true
    }
    if (timedOut) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "SharingTestHooks hold timed out; release it in a finally block")
  }

  /** Suspends until a share is parked at the armed hold. */
  suspend fun awaitHeld(timeoutMs: Long): ShareHoldStatus {
    val reached = withTimeoutOrNull(timeoutMs) { status.first { it.state != ShareHoldState.ARMED } }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "No share reached the armed hold in time")
    if (reached.state != ShareHoldState.HELD) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No share hold is armed or held")
    }
    return reached
  }

  fun release() {
    synchronized(lock) {
      releasesOnPresentation = false
      releasesOnBackground = false
      val value = status.value
      when (value.state) {
        ShareHoldState.HELD -> status.value = ShareHoldStatus(ShareHoldState.RELEASED, value.stage, value.batchId)
        ShareHoldState.ARMED -> { armedStage = null; status.value = idle() }
        else -> Unit
      }
    }
  }

  /** A parked share sees a non-held state and continues. */
  fun reset() {
    synchronized(lock) {
      armedStage = null
      releasesOnPresentation = false
      releasesOnBackground = false
      simulatesBackground = false
      status.value = idle()
    }
  }

  private fun idle() = ShareHoldStatus(ShareHoldState.IDLE, null, null)
}
