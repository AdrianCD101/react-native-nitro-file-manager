package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/** Only the request worker blocks; arrival waiters suspend on the state flow. */
internal class FirstStepHold(timeoutMs: Double, private val subject: String, private val onFinish: (FirstStepHold) -> Unit) {
  private val lock = Any()
  private val release = CountDownLatch(1)
  private val state = MutableStateFlow(FirstStepHoldState.ARMED)
  private val timeoutNanos = TimeUnit.MILLISECONDS.toNanos(timeoutMs.toLong())
  private var deadline: Long? = null

  fun claim(): Boolean = synchronized(lock) {
    if (state.value != FirstStepHoldState.ARMED) return false
    state.value = FirstStepHoldState.CLAIMED
    return true
  }

  suspend fun awaitArrival(timeoutMs: Long) {
    val reached = withTimeoutOrNull(timeoutMs) {
      state.first { it != FirstStepHoldState.ARMED && it != FirstStepHoldState.CLAIMED }
    } ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "No $subject reached the armed hold in time")
    // A request that parked has arrived, even if it was released or timed out before this waiter woke.
    if (reached != FirstStepHoldState.HELD && synchronized(lock) { deadline == null }) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No $subject hold is armed or held")
    }
  }

  fun park() {
    if (!waitForRelease()) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$subject hold timed out")
  }

  /** Returns false on timeout so a move can finish an irreversible mutation. */
  fun waitForRelease(): Boolean {
    try {
      synchronized(lock) {
        if (state.value != FirstStepHoldState.CLAIMED) return true
        deadline = System.nanoTime() + timeoutNanos
        state.value = FirstStepHoldState.HELD
      }
      release.await(timeoutNanos, TimeUnit.NANOSECONDS)
      return synchronized(lock) {
        if (state.value == FirstStepHoldState.HELD) state.value = FirstStepHoldState.TIMED_OUT
        state.value != FirstStepHoldState.TIMED_OUT
      }
    } finally {
      onFinish(this)
    }
  }

  fun release() {
    releaseAndCheckParked()
  }

  /** Returns true only when this call released a worker before its deadline. */
  fun releaseAndCheckParked(): Boolean =
    synchronized(lock) {
      if (isFinished()) return@synchronized false
      val wasParked = state.value == FirstStepHoldState.HELD
      val expired = deadline?.let { System.nanoTime() >= it } == true
      state.value = if (wasParked && expired) {
        FirstStepHoldState.TIMED_OUT
      } else {
        FirstStepHoldState.RELEASED
      }
      release.countDown()
      wasParked && !expired
    }

  fun isFinished(): Boolean = state.value == FirstStepHoldState.RELEASED || state.value == FirstStepHoldState.TIMED_OUT
}
