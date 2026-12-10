package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Cancel and commit make one terminal choice, except [commitCompleted]; begin rejects reuse. */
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

  /** For finished work such as a rename: a cancel that arrived while it ran is too late. */
  fun commitCompleted() { terminal.set(OperationState.COMMITTED) }

  fun commit() {
    if (!terminal.compareAndSet(OperationState.ACTIVE, OperationState.COMMITTED)) {
      requireActive()
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "$subject already completed")
    }
  }
}
