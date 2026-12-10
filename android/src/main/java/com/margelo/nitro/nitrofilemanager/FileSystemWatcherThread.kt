package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import java.util.concurrent.Executors

/**
 * One FIFO lane for every watcher, so watcher state has one owner and needs no locks. A daemon
 * thread, so an idle lane never keeps the process alive.
 */
internal object FileSystemWatcherThread {
  private val dispatcher = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "nitrofilemanager-watcher").apply { isDaemon = true }
  }.asCoroutineDispatcher()

  val scope = CoroutineScope(SupervisorJob() + dispatcher)
}
