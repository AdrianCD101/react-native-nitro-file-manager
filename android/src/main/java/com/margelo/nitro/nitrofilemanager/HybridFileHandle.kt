package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleBackend

/** Explicit close is deterministic; JVM reachability cleanup closes leaked resources on IO.
 * Nitro 0.37.1 dispose() is manual-only, not a GC callback. */
@Keep
@DoNotStrip
class HybridFileHandle(backend: FileHandleBackend, override val mode: FileOpenMode) : HybridFileHandleSpec() {
  private val resource = FileHandleResource(backend)
  private val cleanup = NativeLifetime.watch(this, resource)
  override val isOpen: Boolean get() = resource.isOpen
  override val memorySize: Long get() = if (resource.isOpen) 16L * 1024 else 0L

  private fun <T> use(work: (FileHandleBackend) -> T): T = FileSystemDispatcher.sync {
    try { resource.use(work) } finally { NativeLifetime.keepAlive(this) }
  }

  override fun getOffset(): Double = use { it.offset().toDouble() }
  override fun seek(offset: Double): Unit = use { it.seek(FileSystemByteCount.parse(offset, "offset")) }
  override fun getSize(): Double = use { it.size().toDouble() }

  override fun readBytes(length: Double): ArrayBuffer = use { backend ->
    if (mode != FileOpenMode.READ && mode != FileOpenMode.READ_WRITE) {
      throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The file handle was not opened for reading")
    }
    backend.read(FileSystemByteCount.parse(length, "length"))
  }

  override fun writeBytes(bytes: ArrayBuffer): Unit = use { backend ->
    requireWriteMode()
    backend.write(bytes)
  }

  override fun truncate(size: Double): Unit = use { backend ->
    requireWriteMode()
    backend.truncate(FileSystemByteCount.parse(size, "size"))
  }

  /** Every mode except `read` may change the file. */
  private fun requireWriteMode() {
    if (mode == FileOpenMode.READ) {
      throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The file handle was not opened for writing")
    }
  }

  /** Idempotent. A descriptor close error is reported once; no retry can close a reused FD. */
  override fun close(): Unit = FileSystemDispatcher.sync { cleanup.close() }
  override fun dispose() {
    runCatching { cleanup.close() }
    super.dispose()
  }
}
