package com.margelo.nitro.nitrofilemanager

import android.os.CancellationSignal
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

/** Keeps request's native operation separate while sharing cancellation arbitration. */
@Keep
@DoNotStrip
class HybridRequestOperation : HybridRequestOperationSpec() {
  private val cancellation = OperationCancellation("Request")
  internal val cancellationSignal = CancellationSignal()
  @Volatile
  private var completedProgress: ByteProgress? = null
  override val finalBytesDone: Double? get() = completedProgress?.bytesDone
  override val finalTotalBytes: Double? get() = completedProgress?.totalBytes

  override fun cancel() {
    if (cancellation.cancel()) cancellationSignal.cancel()
  }

  internal fun begin() = cancellation.begin()
  internal fun requireActive() = cancellation.requireActive()
  internal fun commit() = cancellation.commit()
  internal fun commitCompleted() = cancellation.commitCompleted()
  internal fun recordFinalProgress(progress: ByteProgress) {
    completedProgress = progress
  }
}
