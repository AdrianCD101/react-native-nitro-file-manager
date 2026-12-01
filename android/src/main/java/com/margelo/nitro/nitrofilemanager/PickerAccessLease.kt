package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean

/** An access-URI counter, never a back-reference to the entry/backend being watched. */
internal class PickerAccessLease(private val key: String) : AutoCloseable {
  private val closed = AtomicBoolean(false)
  override fun close() {
    if (closed.compareAndSet(false, true)) PickerLiveAccess.release(key)
  }
}
