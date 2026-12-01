package com.margelo.nitro.nitrofilemanager.unifiedfile

import java.nio.ByteBuffer

/** Worker callbacks for cancellable copies, independent of Nitro and destination policy. */
class FileCopyControl(
  val readControl: FileReadControl,
  /** Gets the byte count of each chunk once it is fully written. */
  val afterChunk: (Int) -> Unit,
  val didCreate: () -> Unit,
) {
  fun beforeStep() { readControl.beforeRead() }
}

/** Writes one chunk between the step check and its report. [write] drains [chunk], so its size is taken first. */
internal inline fun FileCopyControl?.writeCounted(chunk: ByteBuffer, write: (ByteBuffer) -> Unit) {
  this?.beforeStep()
  val count = chunk.remaining()
  write(chunk)
  this?.afterChunk?.invoke(count)
}
