package com.margelo.nitro.nitrofilemanager

import android.os.SystemClock

/**
 * Request-worker-owned byte counter. Updates are at least 100 ms apart on the monotonic
 * elapsed-realtime clock, except the first and the final one.
 */
internal class ByteProgressReporter(private val notify: (ByteProgress) -> Unit) {
  private var total: Double? = null
  private var bytes = 0.0
  private var last: Long? = null

  /** The size of the source as opened, or a folder copy's walked total, before its first byte; null or negative when unknown. */
  fun start(total: Long?) {
    this.total = total?.takeIf { it >= 0 }?.toDouble()
  }

  fun advance(count: Int) {
    bytes += count
    val now = SystemClock.elapsedRealtime()
    val previous = last
    if (previous != null && now - previous < THROTTLE_MILLISECONDS) return
    last = now
    emit()
  }

  /**
   * Skips the throttle. Call only once the request has committed. A known total becomes the
   * bytes actually read, so a source that changed size, or a provider that misreported it,
   * still ends with the two equal.
   */
  fun finish() {
    if (total != null) total = bytes
    emit()
  }

  private fun emit() = notify(ByteProgress(bytes, total))

  private companion object {
    const val THROTTLE_MILLISECONDS = 100L
  }
}
