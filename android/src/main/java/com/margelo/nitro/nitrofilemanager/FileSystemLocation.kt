package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * Getters read [current] on the JS thread while a move or rename replaces it from the dispatcher.
 * The entry's only lease holder; its work retains its own, other users get a separate holder.
 */
class FileSystemLocation(initial: UnifiedFile) {
  private val lock = Any()
  private var released = false

  @Volatile
  var current: UnifiedFile = initial
    private set

  /** Only the current backend stays held. */
  fun replace(file: UnifiedFile) {
    val next = if (file is JavaFile) file.withoutImportedMimeType() else file
    val unheld = synchronized(lock) {
      val previous = current
      current = next
      when {
        // A relocation that finishes after release() updates the backend, not the holder.
        released -> next
        previous === next -> null
        else -> previous
      }
    }
    // The relocation that called this retained its own lease, so its work is unaffected.
    (unheld as? AccessLeasedFile)?.release()
  }

  /** Idempotent; later calls still work, unheld. The grant ends once the last holder is gone. */
  fun release() {
    val held = synchronized(lock) {
      if (released) return
      released = true
      current
    }
    (held as? AccessLeasedFile)?.release()
  }
}
