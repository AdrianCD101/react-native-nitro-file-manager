package com.margelo.nitro.nitrofilemanager

import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import java.io.Closeable
import java.io.File

/** Anchors cleanup to an opened directory. /proc/self/fd avoids path-parent replacement
 * races without hidden unlinkat/openat APIs; each opened child also uses O_NOFOLLOW. */
internal class PickerDirectoryDescriptor(path: String) : Closeable {
  private val descriptor: ParcelFileDescriptor
  val directory: File get() = File("/proc/self/fd/${descriptor.fd}")

  init {
    val raw = Os.open(path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 0)
    val duplicate = try {
      if (!OsConstants.S_ISDIR(Os.fstat(raw).st_mode)) {
        throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "Picker cleanup requires a real directory")
      }
      ParcelFileDescriptor.dup(raw)
    } catch (error: Throwable) {
      try { Os.close(raw) } catch (close: Throwable) { error.addSuppressed(close) }
      throw error
    }
    try { Os.close(raw) } catch (error: Throwable) {
      try { duplicate.close() } catch (close: Throwable) { error.addSuppressed(close) }
      throw error
    }
    descriptor = duplicate
  }

  override fun close() { descriptor.close() }
}
