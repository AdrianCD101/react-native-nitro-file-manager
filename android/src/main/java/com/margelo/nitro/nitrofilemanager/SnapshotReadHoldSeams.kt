package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/** URI-targeted read hold. Stores no backend/lease; the read's coroutine retains its snapshot. */
internal object SnapshotReadHoldSeams {
  private val lock = Any()
  private val changes = MutableStateFlow(0L)
  private var target: String? = null
  private var timeoutMs = 0L
  private var generation = 0L
  private var state = PickHoldState.IDLE
  private var retainedAccess = false

  val current: PickHoldState get() = synchronized(lock) { state }

  fun arm(uri: String, timeoutMs: Long) {
    synchronized(lock) {
      if (state == PickHoldState.ARMED || state == PickHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A snapshot read hold is already armed or held")
      }
      generation += 1
      target = uri
      this.timeoutMs = timeoutMs
      retainedAccess = false
      state = PickHoldState.ARMED
      changes.value += 1
    }
  }

  suspend fun pass(uri: String, retainingAccess: Boolean) {
    val (owner, timeout) = synchronized(lock) {
      if (state != PickHoldState.ARMED || target != uri) return
      target = null
      retainedAccess = retainingAccess
      state = PickHoldState.HELD
      changes.value += 1
      generation to timeoutMs
    }
    val released = withTimeoutOrNull(timeout) {
      changes.first { synchronized(lock) { generation != owner || state != PickHoldState.HELD } }
    }
    if (released != null) return
    val timedOut = synchronized(lock) {
      if (generation != owner || state != PickHoldState.HELD) return
      state = PickHoldState.TIMED_OUT
      changes.value += 1
      true
    }
    if (timedOut) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Snapshot read hold timed out; release it in finally")
  }

  suspend fun awaitHeld(timeoutMs: Long): Boolean {
    val owner = synchronized(lock) { generation }
    val reached = withTimeoutOrNull(timeoutMs) {
      changes.first { synchronized(lock) { generation != owner || state != PickHoldState.ARMED } }
    }
    if (reached == null) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "No snapshot read reached the hold in time")
    synchronized(lock) {
      if (generation != owner || state != PickHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No snapshot read is armed or held")
      }
      return retainedAccess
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

  fun reset() {
    synchronized(lock) {
      generation += 1
      target = null
      state = PickHoldState.IDLE
      retainedAccess = false
      changes.value += 1
    }
  }
}
