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
 * Example-only slow open for `slowopen-` documents of [HarnessDocumentsProvider]: it
 * imitates a cloud provider (Google Drive) downloading a file that is not on the device
 * yet, so `openDocument` blocks for [DELAY_MS] before serving the bytes. The wait honours
 * the caller's `CancellationSignal` the way a real provider abandons its download: a
 * cancelled open throws `OperationCanceledException` at once (`slowopen-ioerror-` instead
 * throws `IOException`, exercising providers that report a stopped download as I/O failure). Without a signal the caller
 * cannot stop it and the open runs to the end (T-64).
 *
 * Tests read `cacheDir/harness-slow-open/events.txt` through `file://`. Each open records
 * one line per event through [HarnessEventLog]: `open\t<name>\tsignal|nosignal`, then
 * `cancelled\t<name>` or `served\t<name>`.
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
