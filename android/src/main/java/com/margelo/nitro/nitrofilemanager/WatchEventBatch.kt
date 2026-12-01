package com.margelo.nitro.nitrofilemanager

import android.os.FileObserver

/**
 * Child events of a watched directory accumulated within one debounce window.
 * [drain] merges the flags per child, pairs `MOVED_FROM` and `MOVED_TO` halves in
 * arrival order into `renamed` changes, and reports an unpaired half as the child
 * vanishing from or appearing in the directory, which is what the directory saw.
 */
internal class WatchEventBatch(private val directory: FileUri) {
  private val byName = LinkedHashMap<String, WatchEventPending>()
  private val movedFrom = ArrayList<String>()
  private val movedTo = ArrayList<String>()

  fun add(flags: Int, name: String, isDirectory: Boolean) {
    val pending = byName.getOrPut(name) { WatchEventPending(0, isDirectory) }
    pending.flags = pending.flags or flags
    pending.isDirectory = pending.isDirectory || isDirectory
    if (flags and FileObserver.MOVED_FROM != 0) movedFrom.add(name)
    if (flags and FileObserver.MOVED_TO != 0) movedTo.add(name)
  }

  fun drain(): List<WatchChange> {
    val changes = ArrayList<WatchChange>()
    val paired = HashSet<String>()
    for (index in 0 until minOf(movedFrom.size, movedTo.size)) {
      val from = movedFrom[index]
      val to = movedTo[index]
      val isDirectory = byName[to]?.isDirectory ?: byName[from]?.isDirectory ?: false
      changes.add(
        WatchChange(
          type = WatchEventType.RENAMED,
          uri = childUri(from, isDirectory),
          isDirectory = isDirectory,
          newUri = childUri(to, isDirectory),
          newIsDirectory = isDirectory,
        ),
      )
      paired.add(from)
      paired.add(to)
    }
    for ((name, pending) in byName) {
      if (name in paired) continue
      val uri = childUri(name, pending.isDirectory)
      for (type in typesOf(pending.flags)) {
        changes.add(WatchChange(type, uri, pending.isDirectory, null, null))
      }
    }
    byName.clear()
    movedFrom.clear()
    movedTo.clear()
    return changes
  }

  private fun childUri(name: String, isDirectory: Boolean): String =
    directory.child(name, isDirectory).uri

  /** The unified types one child's merged flags stand for, in lifecycle order. */
  private fun typesOf(flags: Int): List<WatchEventType> {
    val types = ArrayList<WatchEventType>(3)
    if (flags and (FileObserver.CREATE or FileObserver.MOVED_TO) != 0) types.add(WatchEventType.CREATED)
    if (flags and FileObserver.MODIFY != 0) types.add(WatchEventType.MODIFIED)
    if (flags and (FileObserver.DELETE or FileObserver.MOVED_FROM) != 0) types.add(WatchEventType.DELETED)
    return types
  }
}
