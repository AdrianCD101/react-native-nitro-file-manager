package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/** Process-wide pick hold read by the picker at its test stages. Inert until armed by
 * [HybridPickerTestHooks]. There is one hold at a time. The lock guards the armed values and
 * the durable record a claimed hold writes before it reads `held` ([PickerHoldRecords]); a
 * parked pick suspends on the status flow, never on IO or a thread. */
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

  /** Whether the next pick to reach [stage] would park. Does not claim the hold. */
  fun isArmed(stage: PickHoldStage): Boolean = synchronized(lock) { armedStage == stage }

  /** Takes the armed hold for the calling pick when it is armed for [stage]; the caller
   * must then call [wait]. The durable record, naming [requestId] (the import's staging name,
   * null before an import exists), is written first, so a kill after `held` cannot lose it.
   * A record that cannot be written ends the hold unreached and fails the pick. */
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

  /** Suspends until the claimed hold is released. Throws `ioError` when the armed timeout
   * passes first. A timeout is a failure, never a pass. */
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

  /** Parks the calling pick when the hold is armed for [stage], until released. */
  suspend fun pass(stage: PickHoldStage, requestId: String? = null) {
    if (claim(stage, requestId)) wait(stage)
  }

  /** Like [pass], but an accepted cancellation of [operation] also ends the wait, as a running
   * copy notices cancellation at its next check (ADR 0021). The hold then reads `released`. */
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

  /** Suspends until a pick is parked at the armed hold. */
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
