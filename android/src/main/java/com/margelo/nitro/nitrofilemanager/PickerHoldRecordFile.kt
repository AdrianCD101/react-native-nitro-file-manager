package com.margelo.nitro.nitrofilemanager

import android.system.Os
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** Test seam: one small JSON record in app-private storage (not the cache), replaced whole by an
 * atomic rename after an fsync, so a process killed right after [write] returns leaves the
 * complete record for the next process. Only the hold that owns it writes or clears it, under
 * that hold's lock; reads see either the previous record or the new one. */
internal class PickerHoldRecordFile(private val name: String) {
  fun write(record: JSONObject) {
    val directory = directory()
    if (!directory.isDirectory && !directory.mkdirs() && !directory.isDirectory) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not create the picker test hold records directory")
    }
    val pending = File(directory, "$name.pending")
    FileOutputStream(pending).use { stream ->
      stream.write(record.toString().toByteArray(Charsets.UTF_8))
      stream.fd.sync()
    }
    Os.rename(pending.path, File(directory, "$name.json").path)
  }

  fun read(): JSONObject? {
    val file = File(directory(), "$name.json")
    if (!file.exists()) return null
    try {
      return JSONObject(file.readText(Charsets.UTF_8))
    } catch (error: Throwable) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not read the $name record", error)
    }
  }

  fun clear() {
    val directory = directory()
    File(directory, "$name.json").delete()
    File(directory, "$name.pending").delete()
  }

  private fun directory() = File(ApplicationContext.application().noBackupFilesDir, "nfm-picker-test-holds-v1")
}
