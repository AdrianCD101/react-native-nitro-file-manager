package com.margelo.nitro.nitrofilemanager

/**
 * The test holds one transfer claimed as it started. Both are released when it settles, so a
 * transfer that fails before a hold leaves nothing armed for the next one.
 */
internal class TransferHolds private constructor(
  private var chunk: FirstStepHold?,
  private val settle: FirstStepHold?,
) : AutoCloseable {
  /** Claims the holds armed for the next download or upload. */
  constructor() : this(FirstStepHoldSeam.transferChunk.take(), FirstStepHoldSeam.transferSettle.take())

  /** Parks once, after the first chunk and its progress update. A timeout fails the transfer `ioError`. */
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
    /** Claims the holds armed for the next background download. */
    fun forBackgroundDownload() = TransferHolds(FirstStepHoldSeam.backgroundChunk.take(), FirstStepHoldSeam.backgroundSettle.take())

    /** No holds, for a download this process did not start. */
    fun none() = TransferHolds(null, null)
  }
}
