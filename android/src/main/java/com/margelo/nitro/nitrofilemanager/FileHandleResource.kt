package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleBackend

/** Cleanup state cannot reference HybridFileHandle. One monitor excludes close from in-flight IO. */
internal class FileHandleResource(backend: FileHandleBackend) : AutoCloseable {
  private var backend: FileHandleBackend? = backend
  val isOpen: Boolean get() = synchronized(this) { backend != null }
  fun <T> use(work: (FileHandleBackend) -> T): T = synchronized(this) {
    work(backend ?: throw FileSystemException(FileSystemErrorCode.HANDLE_CLOSED, "The file handle is closed"))
  }
  override fun close() = synchronized(this) {
    val resource = backend ?: return@synchronized
    backend = null
    resource.close()
  }
}
