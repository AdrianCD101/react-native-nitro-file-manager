package com.margelo.nitro.nitrofilemanager

import java.lang.ref.PhantomReference
import java.lang.ref.ReferenceQueue
import java.util.concurrent.atomic.AtomicReference

/** [resource] MUST NOT reference the watched owner, directly or via a callback closure. */
internal class NativeCleanupReference(owner: Any, queue: ReferenceQueue<Any>, resource: AutoCloseable) :
  PhantomReference<Any>(owner, queue), AutoCloseable {
  private val resource = AtomicReference<AutoCloseable?>(resource)
  override fun close() {
    val cleanup = resource.getAndSet(null) ?: return
    clear()
    NativeLifetime.remove(this)
    cleanup.close()
  }
}
