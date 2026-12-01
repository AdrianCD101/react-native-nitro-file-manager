package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import java.lang.ref.WeakReference
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch

/** The lock arbitrates JS cancellation, worker failure and main-thread presentation.
 * No IO, platform calls or Nitro callbacks execute while holding it. */
@Keep
@DoNotStrip
class HybridSharingOperation internal constructor(runtime: SharingRuntimeLifetime) : HybridSharingOperationSpec() {
  internal val token = UUID.randomUUID().toString()
  private val runtime = WeakReference(runtime)
  private val lock = Any()
  private var state = SharingOperationState.READY
  private var bound = false
  private val result = CompletableDeferred<ShareResult>()
  override val memorySize: Long get() = 1024

  internal fun belongs(owner: SharingRuntimeLifetime) = runtime.get() === owner

  internal fun bind(): Promise<ShareResult> {
    synchronized(lock) {
      if (bound) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A share operation can only be used once")
      bound = true
      if (state != SharingOperationState.CANCELLED) {
        state = SharingOperationState.PREPARING
        SharingFaultSeams.operationBecameLive()
      }
    }
    return Promise.async(SharingDispatcher.completion) { result.await() }
  }

  /** Throws `cancelled` unless still preparing. An ended runtime is abandoned first. */
  internal fun requireRunning() {
    if (runtime.get()?.isActive != true) abandon()
    synchronized(lock) {
      if (state != SharingOperationState.PREPARING) throw cancelled()
    }
  }

  internal fun commitPresentation() {
    requireRunning()
    synchronized(lock) {
      if (state != SharingOperationState.PREPARING) throw cancelled()
      state = SharingOperationState.PRESENTED
    }
  }

  override fun cancel() { terminate(false) }
  internal fun abandon() { terminate(true) }

  private fun terminate(includePresented: Boolean) {
    val presented = synchronized(lock) {
      val cancellable = when (state) {
        SharingOperationState.READY, SharingOperationState.PREPARING -> true
        SharingOperationState.PRESENTED -> includePresented
        else -> false
      }
      if (!cancellable) return
      val wasPresented = state == SharingOperationState.PRESENTED
      if (state != SharingOperationState.READY) SharingFaultSeams.operationEnded()
      state = SharingOperationState.CANCELLED
      wasPresented
    }
    // Main release is queued before delivery to JS, so an immediate retry follows it.
    if (!presented) SharingDispatcher.main.launch { FileSystemPresentationGate.release(this@HybridSharingOperation) }
    result.completeExceptionally(cancelled())
    // A presented Android chooser cannot safely be force-finished across selection.
    // Its lifecycle owner keeps the reservation and cache pin until real teardown.
  }

  /** Settles with the reported outcome, or rejects when the session observed an error. */
  internal fun finish(outcome: ShareResult?, error: Throwable?) {
    if (outcome == null && error == null) return
    synchronized(lock) {
      if (state != SharingOperationState.PREPARING && state != SharingOperationState.PRESENTED) return
      state = SharingOperationState.FINISHED
      SharingFaultSeams.operationEnded()
    }
    if (error != null) result.completeExceptionally(FileSystemException.convert(error))
    else if (outcome != null) result.complete(outcome)
  }

  internal fun fail(error: Throwable, cleanup: () -> Unit) {
    val accepted = synchronized(lock) {
      if (state == SharingOperationState.PREPARING) {
        state = SharingOperationState.FINISHED
        SharingFaultSeams.operationEnded()
        true
      } else false
    }
    var failure = FileSystemException.convert(error)
    try { cleanup() } catch (cleanupError: Throwable) {
      failure = FileSystemException(failure.code, "${failure.detail}; share cleanup: ${FileSystemException.convert(cleanupError)}", failure)
      // If already cancelled, retained staging is recoverable by the next sweep.
    }
    SharingDispatcher.main.launch { FileSystemPresentationGate.release(this@HybridSharingOperation) }
    if (accepted) result.completeExceptionally(failure)
  }

  private fun cancelled() = FileSystemException(FileSystemErrorCode.CANCELLED, "Sharing preparation was cancelled")
}
