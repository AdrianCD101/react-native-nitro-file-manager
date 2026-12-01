package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import java.util.concurrent.Executors

/**
 * One FIFO lane shared by every watcher. `FileObserver` callbacks, debounce
 * timers, and listener registration all run here in arrival order, so a watcher's
 * mutable state has a single owner and needs no locks. The thread is a daemon so
 * an idle lane never keeps the process alive.
 */
internal object FileSystemWatcherThread {
  private val dispatcher = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "nitrofilemanager-watcher").apply { isDaemon = true }
  }.asCoroutineDispatcher()

  val scope = CoroutineScope(SupervisorJob() + dispatcher)
}
