package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

/**
 * Cancel and commit make one terminal choice (ADR-0001). A rejection reaches JS as a message
 * only, so its HTTP status and resume data are recorded here for the JS wrapper.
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

  /** True when this cancel won. */
  internal fun cancelIfActive(): Boolean {
    if (!cancellation.cancel()) return false
    stop?.invoke()
    return true
  }

  /** Stops calls until [allowCalls] without cancelling, as when the system ends a job. */
  internal fun interruptCalls() {
    interrupted = true
    stop?.invoke()
  }

  internal fun allowCalls() { interrupted = false }

  internal fun begin() = cancellation.begin()
  internal fun requireActive() = cancellation.requireActive()
  internal fun commit() = cancellation.commit()
  internal fun commitCompleted() = cancellation.commitCompleted()

  /** Runs [action] at once when a cancel already won or calls are interrupted. */
  internal fun onCancel(action: () -> Unit) {
    stop = action
    if (isCancelled() || interrupted) action()
  }

  /** `cancelled` when a cancel won. */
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
