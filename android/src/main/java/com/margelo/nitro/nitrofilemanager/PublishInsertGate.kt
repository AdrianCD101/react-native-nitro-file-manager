package com.margelo.nitro.nitrofilemanager

/** One copy worker owns this gate; its first chunk consumes the optional hold. */
internal class PublishInsertGate(
  private val operation: HybridPublishOperation,
  private var hold: FirstStepHold?,
) : MediaStoreInsertGate {
  override fun afterChunk() {
    operation.requireActive()
    val firstChunkHold = hold
    hold = null
    firstChunkHold?.park()
    operation.requireActive()
  }

  override fun commit(reveal: () -> Unit) {
    operation.commit(reveal)
  }
}
