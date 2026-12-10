package com.margelo.nitro.nitrofilemanager

import android.os.SystemClock

/** Preparation-worker-owned aggregate counters. No file is read to estimate its size. */
internal class SharingProgressReporter(sources: List<SharingSource>, private val notify: ((ShareProgress) -> Unit)?) {
  private val count = sources.size.toDouble()
  private val excess = SharingFaultSeams.consumeEstimateExcess()
  private var total = if (sources.all { it.size != null }) sources.sumOf { it.size?.toDouble() ?: 0.0 } + excess else null
  private var bytes = 0.0
  private var files = 0.0
  private var last = 0L

  fun wrote(value: Int) { bytes += value; emit(false) }
  fun completedFile() { files += 1; emit(false) }
  /** [final] skips the throttle; a known total becomes the bytes copied. */
  fun emit(final: Boolean) {
    val now = SystemClock.elapsedRealtime()
    if (!final && now - last < 100) return
    last = now
    if (final && total != null) total = bytes
    notify?.invoke(ShareProgress(bytesDone = bytes, totalBytes = total, filesDone = files, totalFiles = count))
  }
}
