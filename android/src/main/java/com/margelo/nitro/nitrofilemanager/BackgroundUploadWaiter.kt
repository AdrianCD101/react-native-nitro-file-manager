package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise
import java.lang.ref.WeakReference

/**
 * One JS promise waiting on a background upload: the start's, or an attach's. A promise whose
 * JS runtime has ended can receive nothing, so it no longer counts as JS waiting, and the
 * outcome stays stored for the next attach.
 */
internal class BackgroundUploadWaiter(
  val promise: Promise<BackgroundUploadResult>,
  val operation: HybridTransferOperation,
  val onProgress: ((ByteProgress) -> Unit)?,
) {
  private val runtime = WeakReference(NitroModules.applicationContext)

  val isAlive: Boolean
    get() = runtime.get()?.let { it === NitroModules.applicationContext && it.hasActiveReactInstance() } == true
}
