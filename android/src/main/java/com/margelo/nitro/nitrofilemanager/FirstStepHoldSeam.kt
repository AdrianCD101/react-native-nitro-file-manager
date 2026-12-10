package com.margelo.nitro.nitrofilemanager

/** The native request worker and test runtime share only this armed, one-shot barrier. */
internal class FirstStepHoldSeam private constructor(private val subject: String) {
  companion object {
    val request = FirstStepHoldSeam("request")
    val publish = FirstStepHoldSeam("publish")
    val transferChunk = FirstStepHoldSeam("transfer")
    val transferSettle = FirstStepHoldSeam("transfer")
    /** Its own seam, so a foreground transfer never claims it. */
    val backgroundChunk = FirstStepHoldSeam("background download")
    /** Once the file is in place, before the outcome is stored or delivered. */
    val backgroundSettle = FirstStepHoldSeam("background download")
    /** Claimed by the attempt, not the start, so a restarted attempt can take one. */
    val backgroundUploadChunk = FirstStepHoldSeam("background upload")
    /** Once the reply arrived, before the outcome is stored or delivered. */
    val backgroundUploadSettle = FirstStepHoldSeam("background upload")
    private val moveStages = MoveHoldStage.entries.associateWith { stage ->
      FirstStepHoldSeam("move at ${stage.name}")
    }

    fun move(stage: MoveHoldStage): FirstStepHoldSeam = moveStages.getValue(stage)
  }
  private val lock = Any()
  private var hold: FirstStepHold? = null

  fun arm(timeoutMs: Double) {
    validateTimeout(timeoutMs)
    synchronized(lock) {
      if (hold?.isFinished() == false) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A $subject hold is already armed")
      hold = FirstStepHold(timeoutMs, subject, ::clearFinished)
    }
  }

  fun take(): FirstStepHold? = synchronized(lock) { hold?.takeIf { !it.isFinished() && it.claim() } }
  suspend fun awaitArrival(timeoutMs: Long) {
    val current = synchronized(lock) { hold }
      ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "No $subject hold is armed")
    current.awaitArrival(timeoutMs)
  }
  fun release() {
    releaseAndCheckParked()
  }

  fun releaseAndCheckParked(): Boolean {
    val current = synchronized(lock) {
      val current = hold
      hold = null
      return@synchronized current
    }
    return current?.releaseAndCheckParked() == true
  }

  /** Blocks only when armed; a test timeout cannot stop a move from finishing. */
  fun pauseIfArmed() {
    take()?.waitForRelease()
  }

  /** An old worker finishing must never clear a newly armed hold. */
  fun clearFinished(finished: FirstStepHold) {
    synchronized(lock) {
      if (hold === finished && finished.isFinished()) hold = null
    }
  }

  fun validateTimeout(timeoutMs: Double): Long {
    if (!timeoutMs.isFinite() || timeoutMs < 1 || timeoutMs > Int.MAX_VALUE) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "$subject hold timeout must be a positive finite number of milliseconds")
    }
    return timeoutMs.toLong()
  }
}
