package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.PickerAccessLease
import java.util.concurrent.atomic.AtomicBoolean

/** Descriptor and access are one resource. Closing relinquishes its backend lease. */
internal class RetainedFileHandle(private val delegate: FileHandleBackend, private val lease: PickerAccessLease) : FileHandleBackend {
  private val closed = AtomicBoolean(false)
  override fun offset(): Long = delegate.offset()
  override fun seek(offset: Long) = delegate.seek(offset)
  override fun size(): Long = delegate.size()
  override fun read(length: Long): ArrayBuffer = delegate.read(length)
  override fun write(contents: ArrayBuffer) = delegate.write(contents)
  override fun truncate(size: Long) = delegate.truncate(size)
  override fun close() {
    if (!closed.compareAndSet(false, true)) return
    try { delegate.close() } finally { lease.close() }
  }
}
