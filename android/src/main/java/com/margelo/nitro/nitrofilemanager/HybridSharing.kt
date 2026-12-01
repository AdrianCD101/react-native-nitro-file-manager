package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise

@Keep
@DoNotStrip
class HybridSharing : HybridSharingSpec() {
  private val lifetime = SharingRuntimeLifetime()

  override fun open(file: EntryReference): Promise<ShareResult> = OpenRequest.start(file.resolveFile(), lifetime)

  override fun createOperation(): HybridSharingOperationSpec {
    val operation = HybridSharingOperation(lifetime)
    lifetime.track(operation)
    return operation
  }

  override fun share(operation: HybridSharingOperationSpec, request: ShareRequest,
    onProgress: ((ShareProgress) -> Unit)?): Promise<ShareResult> = SharingRequest.start(operation, lifetime, request, onProgress)

  override fun dispose() { lifetime.invalidate(); super.dispose() }
}
