package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Cancel and commit make one terminal choice; begin rejects reuse on both platforms. The one
 * exception is [commitCompleted]: a rename that already happened wins over a cancel that arrived
 * while it ran, so the result still matches what was done.
 */
internal class OperationCancellation(private val subject: String) {
  private val started = AtomicBoolean(false)
  private val terminal = AtomicReference(OperationState.ACTIVE)

  fun cancel(): Boolean = terminal.compareAndSet(OperationState.ACTIVE, OperationState.CANCELLED)

  fun begin() {
    if (!started.compareAndSet(false, true)) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A $subject operation can only be used once")
    requireActive()
  }

  fun requireActive() {
    if (terminal.get() == OperationState.CANCELLED) throw FileSystemException(FileSystemErrorCode.CANCELLED, "$subject was cancelled")
  }

  /**
   * Commits work that has already finished and could not be stopped once it started, such as a
   * rename. A cancel that arrived while that work ran is too late, so this commit wins over it.
   */
  fun commitCompleted() { terminal.set(OperationState.COMMITTED) }

  fun commit() {
    if (!terminal.compareAndSet(OperationState.ACTIVE, OperationState.COMMITTED)) {
      requireActive()
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "$subject already completed")
    }
  }
}
