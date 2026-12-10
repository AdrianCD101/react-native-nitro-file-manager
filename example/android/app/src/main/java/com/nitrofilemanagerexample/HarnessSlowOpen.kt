package com.nitrofilemanagerexample

import android.content.Context
import android.os.CancellationSignal
import android.os.OperationCanceledException
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Imitates a cloud provider (Google Drive) downloading the file: the open blocks for [DELAY_MS],
 * and a cancelled signal throws `OperationCanceledException` at once (`slowopen-ioerror-`:
 * `IOException`). Without a signal the open runs to the end (T-64). Events go to
 * `cacheDir/harness-slow-open/events.txt`: `open`, then `cancelled` or `served`.
 */
internal object HarnessSlowOpen {
  const val PREFIX = "slowopen-"
  const val DELAY_MS = 20_000L

  fun open(context: Context?, file: File, signal: CancellationSignal?): ParcelFileDescriptor {
    record(context, "open\t${file.name}\t${if (signal == null) "nosignal" else "signal"}")
    val cancelled = CountDownLatch(1)
    signal?.setOnCancelListener { cancelled.countDown() }
    if (cancelled.await(DELAY_MS, TimeUnit.MILLISECONDS)) {
      record(context, "cancelled\t${file.name}")
      if (file.name.startsWith("slowopen-ioerror-")) throw IOException("Harness download cancelled with I/O failure: ${file.name}")
      throw OperationCanceledException("Harness download cancelled: ${file.name}")
    }
    record(context, "served\t${file.name}")
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  private fun record(context: Context?, line: String) {
    val cache = requireNotNull(context) { "Provider is not attached to a context" }.cacheDir
    HarnessEventLog.append(File(cache, "harness-slow-open/events.txt"), line)
  }
}
