package com.margelo.nitro.nitrofilemanager

import android.os.SystemClock

/** Worker-owned. Updates are at least 100 ms apart, except the first and the final one. */
internal class ByteProgressReporter(private val notify: (ByteProgress) -> Unit) {
  private var total: Double? = null
  private var bytes = 0.0
  private var last: Long? = null

  /** Null or negative when unknown. */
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

  /** A known total becomes the bytes read, so a source that changed size still ends equal. */
  fun finish() = ByteProgress(bytes, total?.let { bytes })

  private fun emit() = notify(ByteProgress(bytes, total))

  private companion object {
    const val THROTTLE_MILLISECONDS = 100L
  }
}
