package com.nitrofilemanagerexample

import android.content.Context
import java.io.File

/** Tests arm it by writing scope.txt, then read events.txt through `file://`. */
internal object HarnessListingProbe {
  fun record(context: Context?, operation: String, documentId: String) {
    val cache = requireNotNull(context) { "Provider is not attached to a context" }.cacheDir
    val directory = File(cache, "harness-listing-probe")
    val scopeFile = File(directory, "scope.txt")
    if (!scopeFile.isFile) return
    val scope = scopeFile.readText()
    if (scope.isEmpty() || (documentId != scope && !documentId.startsWith("$scope/"))) return
    HarnessEventLog.append(File(directory, "events.txt"), "$operation\t$documentId")
  }
}
