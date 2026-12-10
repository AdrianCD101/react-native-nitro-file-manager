package com.margelo.nitro.nitrofilemanager

import android.os.CancellationSignal
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch

/** The lock arbitrates JS cancellation against IO completion; no IO or callbacks run under it. */
@Keep
@DoNotStrip
class HybridPickerOperation : HybridPickerOperationSpec() {
  override val memorySize: Long get() = 1024

  private val lock = Any()
  private var state = PickerOperationState.READY
  private var reject: ((Throwable) -> Unit)? = null
  private var cleanupOwned = false
  private var cancellationDeferred = false

  /**
   * Lets abort reach a provider still producing the source, such as a downloading cloud file.
   * Cancelled outside the lock: an in-process provider runs its listener on this thread.
   */
  internal val cancellationSignal = CancellationSignal()

  override fun cancel() {
    val reject = synchronized(lock) {
      if (state != PickerOperationState.READY && state != PickerOperationState.RUNNING) return
      state = PickerOperationState.CANCELLED
      if (cleanupOwned) {
        // Reported once the staging or destination is removed (ADR 0021).
        cancellationDeferred = true
        null
      } else {
        this.reject.also { this.reject = null }
      }
    }
    reject?.invoke(cancelled())
    cancellationSignal.cancel()
    // No public API finishes the chooser: it keeps its slot until closed, and its late result is
    // discarded. Never fake dismissal by clearing the routing slot here.
  }

  /** A stale runtime cancels the operation first. */
  internal fun requireRunning() {
    if (!PickerRuntimeOperations.isCurrent(this)) cancel()
    synchronized(lock) {
      if (state == PickerOperationState.CANCELLED) throw cancelled()
    }
  }

  internal fun <T> start(work: suspend () -> T): Promise<T> {
    val result = CompletableDeferred<T>()
    val initialError = synchronized(lock) {
      when (state) {
        PickerOperationState.READY -> {
          state = PickerOperationState.RUNNING
          reject = { result.completeExceptionally(it) }
          null
        }
        PickerOperationState.CANCELLED -> cancelled()
        else -> FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A picker operation can only be used once")
      }
    }
    if (initialError != null) return Promise.rejected(initialError)
    try {
      PickerRuntimeOperations.track(this)
    } catch (error: Throwable) {
      PickerRuntimeOperations.finished(this)
      fail(error)
      return Promise.async(PickerDispatcher.completion) { result.await() }
    }
    // Awaiting settlement is independent of a blocked provider thread. Never cancel the IO job:
    // it owns its streams/staging and must finish its finally blocks even after prompt rejection.
    PickerDispatcher.io.launch {
      try {
        requireRunning()
        val value = work()
        requireRunning()
        val accepted = synchronized(lock) {
          if (state == PickerOperationState.RUNNING || state == PickerOperationState.COMMITTING) {
            state = PickerOperationState.SUCCEEDED
            reject = null
            true
          } else false
        }
        if (accepted) result.complete(value)
      } catch (error: Throwable) {
        fail(error)
      } finally { PickerRuntimeOperations.finished(this@HybridPickerOperation) }
    }
    return Promise.async(PickerDispatcher.completion) { result.await() }
  }

  internal fun fail(error: Throwable) {
    decideFailure(error)?.invoke()
  }

  /** From now on a cancellation is reported only after the owner's cleanup (ADR 0021). */
  internal fun ownCleanup() {
    synchronized(lock) { if (state == PickerOperationState.RUNNING) cleanupOwned = true }
  }

  /**
   * Terminal now, so a later abort cannot replace the primary error. Run the returned report after
   * cleanup (ADR 0021); null when the operation had ended.
   */
  internal fun decideFailure(error: Throwable): (() -> Unit)? {
    var deferredCancellation = false
    val reject = synchronized(lock) {
      if (state == PickerOperationState.CANCELLED && cancellationDeferred) {
        cancellationDeferred = false
        deferredCancellation = true
      } else if (state == PickerOperationState.RUNNING || state == PickerOperationState.COMMITTING) {
        state = PickerOperationState.FAILED
      } else {
        return null
      }
      this.reject.also { this.reject = null }
    } ?: return null
    val failure = if (deferredCancellation) cancelled() else FileSystemException.convert(error)
    return { reject(failure) }
  }

  /** Reserves the result before the atomic staging rename, so a late cancellation loses. */
  internal fun publish(rename: () -> Unit) {
    requireRunning()
    synchronized(lock) {
      if (state == PickerOperationState.CANCELLED) throw cancelled()
      check(state == PickerOperationState.RUNNING)
      state = PickerOperationState.COMMITTING
    }
    rename()
  }

  private fun cancelled() = FileSystemException(FileSystemErrorCode.CANCELLED, "The picker operation was cancelled")
}
