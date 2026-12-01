package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.CancellationSignal

/**
 * Storage needs a step check before each read or listed entry, a signal for interruptible
 * provider opens and queries, and a hook after each listed entry (a no-op for copies).
 * [onOpen], when set, gets the size of the source a chunked read opened, or null when the
 * size is unknown; backends skip the size lookup when it is not set.
 */
class FileReadControl(
  val beforeRead: () -> Unit,
  val cancellationSignal: CancellationSignal?,
  val afterEntry: () -> Unit = {},
  val onOpen: ((Long?) -> Unit)? = null,
)
