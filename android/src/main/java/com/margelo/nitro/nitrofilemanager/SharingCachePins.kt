package com.margelo.nitro.nitrofilemanager

/** Binder/provider callbacks and preparation workers share only these reference counts. */
internal object SharingCachePins {
  private val paths = mutableMapOf<String, Int>()
  private val removing = mutableSetOf<String>()

  fun retain(path: String) {
    synchronized(paths) {
      if (removing.contains(path)) throw java.io.FileNotFoundException("The share-cache source is being removed")
      paths[path] = (paths[path] ?: 0) + 1
    }
  }
  fun release(path: String) {
    synchronized(paths) {
      val count = paths[path] ?: return
      if (count > 1) paths[path] = count - 1 else paths.remove(path)
    }
  }
  fun contains(path: String): Boolean = synchronized(paths) { paths.containsKey(path) || removing.contains(path) }

  fun beginRemoval(path: String): Boolean = synchronized(paths) {
    if (contains(path)) false else removing.add(path)
  }

  fun endRemoval(path: String) { synchronized(paths) { removing.remove(path) } }
}
