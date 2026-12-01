package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

/**
 * The hidden operation of one transfer. Cancel and commit make one terminal choice (ADR-0001);
 * a cancel that wins also stops the running HTTP call. A rejection reaches JS as a message only,
 * so the HTTP status and resume data it carries are recorded here for the JS wrapper to read.
 */
@Keep
@DoNotStrip
class HybridTransferOperation : HybridTransferOperationSpec() {
  private val cancellation = OperationCancellation("Transfer")
  @Volatile private var stop: (() -> Unit)? = null
  @Volatile private var interrupted = false
  @Volatile private var status: Double? = null
  @Volatile private var resume: String? = null

  override val httpStatus: Double? get() = status
  override val resumeData: String? get() = resume

  override fun cancel() {
    cancelIfActive()
  }

  /** Cancels unless the transfer already ended. True when this cancel won. */
  internal fun cancelIfActive(): Boolean {
    if (!cancellation.cancel()) return false
    stop?.invoke()
    return true
  }

  /**
   * Stops the running call, and every call that starts before [allowCalls], without cancelling
   * the transfer: a stop from outside, such as the system ending a background download's job.
   */
  internal fun interruptCalls() {
    interrupted = true
    stop?.invoke()
  }

  /** Ends [interruptCalls], for the next run of the same transfer. */
  internal fun allowCalls() { interrupted = false }

  internal fun begin() = cancellation.begin()
  internal fun requireActive() = cancellation.requireActive()
  internal fun commit() = cancellation.commit()
  internal fun commitCompleted() = cancellation.commitCompleted()

  /** Stops the running call when a cancel wins; runs [action] at once when one already has. */
  internal fun onCancel(action: () -> Unit) {
    stop = action
    if (isCancelled() || interrupted) action()
  }

  /** The error a transfer rejects with: `cancelled` when a cancel won, otherwise [error] itself. */
  internal fun rejection(error: Throwable): FileSystemException = try {
    cancellation.requireActive()
    FileSystemException.convert(error)
  } catch (cancelled: FileSystemException) {
    cancelled
  }

  internal fun recordStatus(code: Int) { status = code.toDouble() }

  internal fun recordResumeData(data: String) { resume = data }

  private fun isCancelled(): Boolean = try {
    cancellation.requireActive()
    false
  } catch (_: FileSystemException) {
    true
  }
}
