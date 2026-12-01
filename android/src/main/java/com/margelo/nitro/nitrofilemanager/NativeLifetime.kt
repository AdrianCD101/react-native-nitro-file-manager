package com.margelo.nitro.nitrofilemanager

import android.util.Log
import kotlinx.coroutines.launch
import java.lang.ref.ReferenceQueue
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/** API-21-compatible JVM cleanup. The collector only queues work, never provider IO. */
internal object NativeLifetime {
  private val queue = ReferenceQueue<Any>()
  private val references = Collections.newSetFromMap(ConcurrentHashMap<NativeCleanupReference, Boolean>())
  @Volatile private var fence: Any? = null

  init {
    Thread({
      while (true) {
        try {
          val reference = queue.remove() as NativeCleanupReference
          PickerDispatcher.io.launch {
            try {
              reference.close()
            } catch (error: Throwable) {
              Log.w("NitroFileManager", "Native resource cleanup failed", error)
            }
          }
        } catch (_: InterruptedException) {
          // The process owns this daemon; a runtime reload does not stop it.
        }
      }
    }, "NFM-reference-queue").apply { isDaemon = true; start() }
  }

  fun watch(owner: Any, resource: AutoCloseable): NativeCleanupReference {
    val reference = NativeCleanupReference(owner, queue, resource)
    references.add(reference)
    keepAlive(owner)
    return reference
  }

  fun remove(reference: NativeCleanupReference) { references.remove(reference) }

  /** Volatile publication cannot be eliminated as an empty monitor could be. Unlike
   * Reference.reachabilityFence this works on API 23, and retains no permanent owner. */
  fun keepAlive(owner: Any) {
    fence = owner
    fence = null
  }
}
