package com.margelo.nitro.nitrofilemanager

/** Released when the transfer settles, so one that fails before a hold leaves nothing armed. */
internal class TransferHolds private constructor(
  private var chunk: FirstStepHold?,
  private val settle: FirstStepHold?,
) : AutoCloseable {
  constructor() : this(FirstStepHoldSeam.transferChunk.take(), FirstStepHoldSeam.transferSettle.take())

  /** After the first chunk's progress update. A timeout fails the transfer `ioError`. */
  fun afterChunk() {
    val current = chunk
    chunk = null
    current?.park()
  }

  /** Parks after the commit. A timeout there cannot fail a transfer that has already finished. */
  fun beforeSettle() {
    try {
      settle?.park()
    } catch (_: FileSystemException) {
      // The hold timed out; the transfer finished regardless.
    }
  }

  override fun close() {
    chunk?.release()
    settle?.release()
  }

  companion object {
    fun forBackgroundDownload() = TransferHolds(FirstStepHoldSeam.backgroundChunk.take(), FirstStepHoldSeam.backgroundSettle.take())

    /** No holds, for a download this process did not start. */
    fun none() = TransferHolds(null, null)
  }
}
