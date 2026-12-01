package com.nitrofilemanagerexample

import java.io.File
import java.io.IOException

/**
 * Example-only event logs that tests poll through `file://` while provider threads write them.
 * An append writes the whole log to a sibling and renames it over the log, so a reader sees the
 * log before or after an event, never a file that grows during its read. The library rejects such
 * a read with `ioError: File grew while reading`.
 */
internal object HarnessEventLog {
  /** Binder threads may record concurrently; serialize appends so each event is one complete line. */
  @Synchronized
  fun append(log: File, line: String) {
    val directory = requireNotNull(log.parentFile) { "An event log needs a folder" }
    directory.mkdirs()
    val next = File(directory, "${log.name}.next")
    next.writeText((if (log.isFile) log.readText() else "") + line + "\n")
    if (!next.renameTo(log)) throw IOException("Could not replace ${log.path}")
  }
}
