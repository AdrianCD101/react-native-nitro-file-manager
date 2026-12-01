package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * The current backend of an entry. Getters read it on the JS thread while a
 * later move or rename replaces it from the dispatcher after success. Callers
 * that start a second operation before awaiting the first see whichever backend
 * was current when their operation began; that ordering is the caller's job.
 *
 * The location is its entry's holder: a `content://` backend's lease lasts while the
 * entry holds that backend, until collection or until [release] gives it up for good.
 * Nothing else shares the held backend object: work the entry starts retains its own
 * lease, and other users get a separate holder (see `HybridFile.backend`).
 */
class FileSystemLocation(initial: UnifiedFile) {
  private val lock = Any()
  private var released = false

  @Volatile
  var current: UnifiedFile = initial
    private set

  /** Install the backend a move or rename produced. Only the current backend stays held. */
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

  /**
   * Give this holder's lease up now (the entry's `dispose()`). Idempotent. The backend
   * still serves later calls, without a hold. Work that already retained its own lease
   * keeps it until it settles; the grant is released once the last holder is gone.
   */
  fun release() {
    val held = synchronized(lock) {
      if (released) return
      released = true
      current
    }
    (held as? AccessLeasedFile)?.release()
  }
}
