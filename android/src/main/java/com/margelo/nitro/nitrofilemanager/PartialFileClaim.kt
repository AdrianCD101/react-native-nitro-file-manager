package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch

/**
 * A foreground download's hold on the partial file it writes. A resume takes the file over from a
 * download that still runs, so two never write it at once (ADR-0027).
 */
internal class PartialFileClaim(private val operation: HybridTransferOperation) {
  private val released = CountDownLatch(1)
  @Volatile private var partialName: String? = null

  /** Cancels the download that holds the file, if any, and waits until it has stopped. */
  fun take(partialName: String) {
    this.partialName = partialName
    val previous = claims.put(partialName, this) ?: return
    previous.operation.cancelIfActive()
    previous.released.await()
  }

  fun release() {
    partialName?.let { claims.remove(it, this) }
    released.countDown()
  }

  private companion object {
    val claims = ConcurrentHashMap<String, PartialFileClaim>()
  }
}
