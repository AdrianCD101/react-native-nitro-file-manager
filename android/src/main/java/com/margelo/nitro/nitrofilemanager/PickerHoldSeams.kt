package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * One pick hold at a time, inert until [HybridPickerTestHooks] arms it. The lock guards the armed
 * values and the durable record ([PickerHoldRecords]); a parked pick suspends on the status flow.
 */
internal object PickerHoldSeams {
  private val lock = Any()
  private var armedStage: PickHoldStage? = null
  private var armedTimeoutMs = 0L
  private val status = MutableStateFlow(idle())

  val current: PickHoldStatus get() = status.value

  fun arm(stage: PickHoldStage, timeoutMs: Long) {
    synchronized(lock) {
      val state = status.value.state
      if (state == PickHoldState.ARMED || state == PickHoldState.HELD) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A pick hold is already armed or held; release it first")
      }
      armedStage = stage
      armedTimeoutMs = timeoutMs
      status.value = PickHoldStatus(PickHoldState.ARMED, stage)
    }
  }

  /** Does not claim the hold. */
  fun isArmed(stage: PickHoldStage): Boolean = synchronized(lock) { armedStage == stage }

  /**
   * The caller must then call [wait]. The record of [requestId], the import's staging name, is
   * written before `held`, so a kill cannot lose it; a failed write fails the pick.
   */
  fun claim(stage: PickHoldStage, requestId: String? = null): Boolean = synchronized(lock) {
    if (armedStage != stage) return false
    armedStage = null
    try {
      PickerHoldRecords.recordPick(stage, requestId)
    } catch (error: Throwable) {
      status.value = idle()
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not record the pick hold", error)
    }
    status.value = PickHoldStatus(PickHoldState.HELD, stage)
    true
  }

  /** A timeout throws `ioError`: it is a failure, never a pass. */
  suspend fun wait(stage: PickHoldStage) {
    val timeoutMs = synchronized(lock) { armedTimeoutMs }
    val released = withTimeoutOrNull(timeoutMs) { status.first { it.state != PickHoldState.HELD } }
    if (released != null) return
    val timedOut = synchronized(lock) {
      if (status.value.state != PickHoldState.HELD) return
      status.value = PickHoldStatus(PickHoldState.TIMED_OUT, stage)
      true
    }
    if (timedOut) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "PickerTestHooks hold timed out; release it in a finally block")
  }

  suspend fun pass(stage: PickHoldStage, requestId: String? = null) {
    if (claim(stage, requestId)) wait(stage)
  }

  /** A cancellation of [operation] also ends the wait, reading `released` (ADR 0021). */
  suspend fun pass(stage: PickHoldStage, requestId: String?, operation: HybridPickerOperation) {
    if (!claim(stage, requestId)) return
    operation.cancellationSignal.setOnCancelListener { cancelHeld(stage) }
    try {
      wait(stage)
    } finally {
      operation.cancellationSignal.setOnCancelListener(null)
    }
  }

  private fun cancelHeld(stage: PickHoldStage) {
    synchronized(lock) {
      val value = status.value
      if (value.state == PickHoldState.HELD && value.stage == stage) {
        status.value = PickHoldStatus(PickHoldState.RELEASED, stage)
      }
    }
  }

  suspend fun awaitHeld(timeoutMs: Long): PickHoldStatus {
    val reached = withTimeoutOrNull(timeoutMs) { status.first { it.state != PickHoldState.ARMED } }
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "No pick reached the armed hold in time")
    if (reached.state != PickHoldState.HELD) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No pick hold is armed or held")
    }
    return reached
  }

  fun release() {
    synchronized(lock) {
      val value = status.value
      when (value.state) {
        PickHoldState.HELD -> status.value = PickHoldStatus(PickHoldState.RELEASED, value.stage)
        PickHoldState.ARMED -> { armedStage = null; status.value = idle() }
        else -> Unit
      }
    }
  }

  /** A parked pick sees a non-held state and continues. The durable record is cleared too. */
  fun reset() {
    synchronized(lock) {
      armedStage = null
      status.value = idle()
      PickerHoldRecords.clearPick()
    }
  }

  private fun idle() = PickHoldStatus(PickHoldState.IDLE, null)
}
