package com.nitrofilemanagerexample

import java.io.File
import java.io.IOException

/** An append renames a full copy over the log: the library rejects a file that grows mid-read. */
internal object HarnessEventLog {
  /** Binder threads may record concurrently; each event must be one complete line. */
  @Synchronized
  fun append(log: File, line: String) {
    val directory = requireNotNull(log.parentFile) { "An event log needs a folder" }
    directory.mkdirs()
    val next = File(directory, "${log.name}.next")
    next.writeText((if (log.isFile) log.readText() else "") + line + "\n")
    if (!next.renameTo(log)) throw IOException("Could not replace ${log.path}")
  }
}
