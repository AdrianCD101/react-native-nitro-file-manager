package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Stores only the access facts the parked work reports, never a backend or lease. [recordHeld]
 * runs under the lock before the state reads `held`; a failed record fails the work `ioError`.
 */
internal class ScopedHoldSeam<A : Any>(
  private val work: String,
  private val recordHeld: (key: String) -> Unit = {},
  private val clearRecord: () -> Unit = {},
) {
  private val lock = Any()
  private val changes = MutableStateFlow(0L)
  private var target: String? = null
  private var timeoutMs = 0L
  private var generation = 0L
  private var state = PickHoldState.IDLE
  private var access: A? = null

  val current: PickHoldState get() = synchronized(lock) { state }

  /** A new generation cannot recapture a previously released worker. */
  fun arm(uri: String, timeoutMs: Long) {
    synchronized(lock) {
      if (state == PickHoldState.ARMED || state == PickHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A $work hold is already armed or held")
      }
      generation += 1
      target = uri
      this.timeoutMs = timeoutMs
      access = null
      state = PickHoldState.ARMED
      changes.value += 1
    }
  }

  /**
   * Called after the worker captured its backends, before its I/O. [entry]'s URI, which a provider
   * may have to resolve, and [access] are evaluated only while armed.
   */
  suspend fun pass(entry: UnifiedFile, access: () -> A) {
    if (current != PickHoldState.ARMED) return
    pass(entry.uri, access)
  }

  suspend fun pass(key: String, access: () -> A) {
    if (current != PickHoldState.ARMED) return
    val (owner, timeout) = synchronized(lock) {
      if (state != PickHoldState.ARMED || target != key) return
      target = null
      try {
        recordHeld(key)
      } catch (error: Throwable) {
        state = PickHoldState.IDLE
        changes.value += 1
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not record the $work hold", error)
      }
      this.access = access()
      state = PickHoldState.HELD
      changes.value += 1
      generation to timeoutMs
    }
    val released = withTimeoutOrNull(timeout) {
      changes.first { synchronized(lock) { generation != owner || state != PickHoldState.HELD } }
    }
    if (released != null) return
    synchronized(lock) {
      if (generation != owner || state != PickHoldState.HELD) return
      state = PickHoldState.TIMED_OUT
      changes.value += 1
    }
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The $work hold timed out; release it in finally")
  }

  suspend fun awaitHeld(timeoutMs: Long): A {
    val owner = synchronized(lock) { generation }
    val reached = withTimeoutOrNull(timeoutMs) {
      changes.first { synchronized(lock) { generation != owner || state != PickHoldState.ARMED } }
    }
    if (reached == null) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "No $work reached the hold in time")
    synchronized(lock) {
      val held = access
      if (generation != owner || state != PickHoldState.HELD || held == null) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No $work is armed or held")
      }
      return held
    }
  }

  fun release() {
    synchronized(lock) {
      when (state) {
        PickHoldState.HELD -> state = PickHoldState.RELEASED
        PickHoldState.ARMED -> { target = null; state = PickHoldState.IDLE }
        else -> return
      }
      changes.value += 1
    }
  }

  /** Reset also releases any worker and invalidates observers of the old generation. */
  fun reset() {
    synchronized(lock) {
      generation += 1
      target = null
      state = PickHoldState.IDLE
      access = null
      clearRecord()
      changes.value += 1
    }
  }
}
