package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

/** Keeps publish's native operation separate while sharing cancellation arbitration. */
@Keep
@DoNotStrip
class HybridPublishOperation : HybridPublishOperationSpec() {
  private val cancellation = OperationCancellation("Publish")

  override fun cancel() { cancellation.cancel() }

  internal fun begin() = cancellation.begin()
  internal fun requireActive() = cancellation.requireActive()
  internal fun commit(work: () -> Unit) {
    cancellation.commit()
    work()
  }
}
