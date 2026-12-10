package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.CancellationSignal

/** Backends skip the size lookup when [onOpen] is null; it gets null for an unknown size. */
class FileReadControl(
  val beforeRead: () -> Unit,
  val cancellationSignal: CancellationSignal?,
  val afterEntry: () -> Unit = {},
  val onOpen: ((Long?) -> Unit)? = null,
)
