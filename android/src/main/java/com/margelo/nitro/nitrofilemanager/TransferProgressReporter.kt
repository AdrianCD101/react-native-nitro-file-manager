package com.margelo.nitro.nitrofilemanager

import android.os.SystemClock

/**
 * Transfer-owned byte counter with absolute counts. Updates are at least 100 ms apart, except the
 * first and the final one; a count that would go down is ignored, as a body sent again would be.
 */
internal class TransferProgressReporter(private val notify: (ByteProgress) -> Unit) {
  private var done = 0L
  private var total: Long? = null
  private var last: Long? = null

  /** The bytes already done, such as a partial file's, and the whole length when known. Reports nothing. */
  fun start(done: Long, total: Long?) {
    this.done = done
    this.total = total
  }

  fun update(done: Long) {
    if (done < this.done) return
    this.done = done
    val now = SystemClock.elapsedRealtime()
    val previous = last
    if (previous != null && now - previous < THROTTLE_MILLISECONDS) return
    last = now
    emit()
  }

  /** Skips the throttle. Call only once the transfer has committed. A known total becomes the bytes done. */
  fun finish() {
    if (total != null) total = done
    emit()
  }

  private fun emit() = notify(ByteProgress(done.toDouble(), total?.toDouble()))

  private companion object {
    const val THROTTLE_MILLISECONDS = 100L
  }
}
