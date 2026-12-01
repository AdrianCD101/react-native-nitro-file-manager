package com.margelo.nitro.nitrofilemanager

/** Main-thread-owned gate. Identity-checked release cannot free a replacement. */
internal object FileSystemPresentationGate {
  private var owner: Any? = null
  val hasPresentation: Boolean get() = owner != null

  fun acquire(token: Any) {
    if (owner != null) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A picker or share presentation is already in progress")
    owner = token
  }

  fun release(token: Any) {
    if (owner === token) owner = null
  }
}
