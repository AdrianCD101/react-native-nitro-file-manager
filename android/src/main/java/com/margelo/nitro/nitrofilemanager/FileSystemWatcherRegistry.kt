package com.margelo.nitro.nitrofilemanager

import java.io.File

/**
 * One [WatchedPathObserver] per watched path. Watchers attach on creation and
 * detach when they stop or are collected; the observer stops when its last
 * watcher leaves. The lock covers only the table and the observer's watcher
 * list; events are delivered outside it.
 */
internal object FileSystemWatcherRegistry {
  private val lock = Any()
  private val observers = HashMap<String, WatchedPathObserver>()

  fun attach(path: File, watcher: HybridFileSystemWatcher): WatchedPathObserver = synchronized(lock) {
    val key = path.path
    val existing = observers[key]
    if (existing != null) {
      existing.add(watcher)
      return@synchronized existing
    }
    val observer = WatchedPathObserver(path)
    observer.add(watcher)
    observers[key] = observer
    observer.startWatching()
    return@synchronized observer
  }

  fun detach(observer: WatchedPathObserver, watcher: HybridFileSystemWatcher) {
    val stop = synchronized(lock) {
      val remaining = observer.remove(watcher)
      if (!remaining && observers[observer.path.path] === observer) {
        observers.remove(observer.path.path)
      }
      !remaining
    }
    if (stop) observer.stopWatching()
  }

  /** A snapshot of the observer's live watchers, purging collected ones. Empty once the observer was dropped. */
  fun liveWatchers(observer: WatchedPathObserver): List<HybridFileSystemWatcher> = synchronized(lock) {
    observer.liveWatchers()
  }
}
