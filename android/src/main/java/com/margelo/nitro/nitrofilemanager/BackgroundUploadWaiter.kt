package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise
import java.lang.ref.WeakReference

/** A promise of an ended runtime no longer counts as waiting, so the outcome stays stored. */
internal class BackgroundUploadWaiter(
  val promise: Promise<BackgroundUploadResult>,
  val operation: HybridTransferOperation,
  val onProgress: ((ByteProgress) -> Unit)?,
) {
  private val runtime = WeakReference(NitroModules.applicationContext)

  val isAlive: Boolean
    get() = runtime.get()?.let { it === NitroModules.applicationContext && it.hasActiveReactInstance() } == true
}
