package com.margelo.nitro.nitrofilemanager

import android.os.FileObserver
import java.io.File
import java.lang.ref.WeakReference

/**
 * The single `FileObserver` for one path, shared by every watcher of that path
 * through [FileSystemWatcherRegistry]. Android keys observers by inotify watch
 * descriptor, and one path always yields one descriptor, so a second
 * `FileObserver` on the same path would replace the first and stopping either
 * would remove the kernel watch; fanning out here avoids both.
 *
 * Watchers are held weakly: Android keeps every started observer in a
 * process-wide table, and a strong reference would keep a watcher whose JS object
 * was collected alive forever.
 */
@Suppress("DEPRECATION") // The File-based constructor needs API 29; the library supports 24.
internal class WatchedPathObserver(val path: File) : FileObserver(path.path, MASK) {
  private val watchers = ArrayList<WeakReference<HybridFileSystemWatcher>>()

  /** Called under the registry lock. */
  fun add(watcher: HybridFileSystemWatcher) {
    watchers.add(WeakReference(watcher))
  }

  /** Called under the registry lock; returns whether any live watcher remains. */
  fun remove(watcher: HybridFileSystemWatcher): Boolean {
    watchers.removeAll { it.get().let { target -> target == null || target === watcher } }
    return watchers.isNotEmpty()
  }

  override fun onEvent(event: Int, path: String?) {
    val targets = FileSystemWatcherRegistry.liveWatchers(this)
    if (targets.isEmpty()) return
    for (target in targets) target.onObserverEvent(event, path)
  }

  /** Called under the registry lock. */
  fun liveWatchers(): List<HybridFileSystemWatcher> {
    val live = ArrayList<HybridFileSystemWatcher>(watchers.size)
    watchers.removeAll { reference ->
      val target = reference.get()
      if (target != null) live.add(target)
      target == null
    }
    return live
  }

  companion object {
    /** Attribute changes are excluded: implicit timestamp updates would report every write twice. */
    const val MASK = FileObserver.CREATE or FileObserver.MODIFY or FileObserver.DELETE or
      FileObserver.DELETE_SELF or FileObserver.MOVED_FROM or FileObserver.MOVED_TO or FileObserver.MOVE_SELF

    /** inotify's directory bit, which `FileObserver` leaves in the raw event mask but does not name. */
    const val IN_ISDIR = 0x40000000
  }
}
