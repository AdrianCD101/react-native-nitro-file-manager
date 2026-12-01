package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * One-shot, URI-targeted hold for one kind of scoped work, such as a directory list or a
 * relocation. It stores only the access facts the parked work reports, never a backend or
 * lease: the suspended work's coroutine retains the backends it captured. [work] names the
 * held operation in error messages, such as "directory list".
 *
 * [recordHeld] and [clearRecord] let a hold keep a durable record of the parked work: the
 * record is written under the lock before the state reads `held` (so an observer that sees
 * `held` can rely on it), and cleared by [reset]. A record that cannot be written ends the hold
 * unreached and fails the work with `ioError`.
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

  /** Arm the next pass for [uri]; a new generation cannot recapture a previously released worker. */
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
   * Called by the worker after it captured its backends, before the work's I/O. Unarmed, it
   * only reads the state: [entry]'s URI, which a provider may have to resolve, and [access]
   * are evaluated only while armed.
   */
  suspend fun pass(entry: UnifiedFile, access: () -> A) {
    if (current != PickHoldState.ARMED) return
    pass(entry.uri, access)
  }

  /** The same pass for work keyed by a string the worker already holds, such as a grant record. */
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

  /** Observe the parked work and return the access it reported. */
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

  /** Continue the parked work, or disarm a hold that was never reached. */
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
