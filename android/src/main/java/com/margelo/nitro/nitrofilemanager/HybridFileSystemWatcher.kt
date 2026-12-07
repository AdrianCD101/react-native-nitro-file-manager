package com.margelo.nitro.nitrofilemanager

import android.os.FileObserver
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File

/**
 * One observation of a `file://` entry through inotify. JS calls arrive on the JS
 * thread and only read [active] or enqueue work; everything else, including
 * listener registration, runs on [FileSystemWatcherThread] in arrival order, so
 * the pending state has one owner.
 *
 * The shared path observer holds this object weakly and nothing else retains it,
 * so a watcher JS dropped without `stop()` is collected and [finalize] detaches it.
 */
@Keep
@DoNotStrip
class HybridFileSystemWatcher internal constructor(
  location: FileUri,
  options: WatchOptions?,
) : HybridFileSystemWatcherSpec() {
  private val path = File(location.path)
  private val uri = location.uri
  private val isWatchingDirectory = location.isDirectory
  private val debounceMs: Long = (options?.debounceMs ?: DEFAULT_DEBOUNCE_MS).toLong().coerceAtLeast(0)
  private val allowedTypes: Set<WatchEventType>? = options?.events?.toSet()
  private val scope = FileSystemWatcherThread.scope
  private val observer: WatchedPathObserver

  @Volatile
  private var active = true

  // Owned by the watcher lane.
  private val listeners = ArrayList<(WatchChange) -> Unit>()
  private val batch = WatchEventBatch(location)
  private var fileFlags = 0
  private var flushJob: Job? = null

  init {
    if (!path.exists()) {
      throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Cannot watch a missing entry: $uri")
    }
    if (path.isDirectory != isWatchingDirectory) {
      val code = if (isWatchingDirectory) FileSystemErrorCode.NOT_A_DIRECTORY else FileSystemErrorCode.IS_A_DIRECTORY
      throw FileSystemException(code, "The entry at $uri is not the expected kind")
    }
    if (!path.canRead()) {
      throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Cannot read $uri")
    }
    observer = FileSystemWatcherRegistry.attach(path, this)
  }

  override val isActive: Boolean
    get() = active

  /** The inotify watch plus the observer thread's share; lets the VM reclaim a forgotten watcher. */
  override val memorySize: Long
    get() = if (active) WATCHER_MEMORY_SIZE else 0L

  override fun stop() {
    deactivate()
  }

  override fun addOnChangeListener(listener: (change: WatchChange) -> Unit): WatcherListenerSubscription {
    scope.launch { if (active) listeners.add(listener) }
    return WatcherListenerSubscription { scope.launch { listeners.remove(listener) } }
  }

  override fun dispose() {
    deactivate()
    super.dispose()
  }

  @Suppress("ProtectedInFinal")
  protected fun finalize() {
    deactivate()
  }

  /** Called on the observer thread; hop onto the lane so events stay ordered with everything else. */
  internal fun onObserverEvent(flags: Int, name: String?) {
    scope.launch { handle(flags, name) }
  }

  /** Stop delivering and observing. Idempotent and callable from any thread. */
  private fun deactivate() {
    if (!active) return
    active = false
    FileSystemWatcherRegistry.detach(observer, this)
    scope.launch {
      flushJob?.cancel()
      flushJob = null
      listeners.clear()
    }
  }

  // Everything below runs on the lane.

  private fun handle(rawFlags: Int, name: String?) {
    if (!active) return
    val flags = rawFlags and FileObserver.ALL_EVENTS
    if (flags and (FileObserver.DELETE_SELF or FileObserver.MOVE_SELF) != 0) {
      // Children are reported gone before their directory is.
      flush()
      val type = if (flags and FileObserver.DELETE_SELF != 0) WatchEventType.DELETED else WatchEventType.RENAMED
      emit(WatchChange(type, uri, isWatchingDirectory, null, null))
      deactivate()
      return
    }
    if (flags == 0) return
    if (isWatchingDirectory) {
      // Events without a name concern the directory's own inode; the self events above cover those.
      if (name == null) return
      val isDirectory = rawFlags and WatchedPathObserver.IN_ISDIR != 0 || File(path, name).isDirectory
      batch.add(flags, name, isDirectory)
    } else {
      fileFlags = fileFlags or flags
    }
    if (debounceMs == 0L) {
      flush()
      return
    }
    flushJob?.cancel()
    flushJob = scope.launch {
      delay(debounceMs)
      flushJob = null
      flush()
    }
  }

  private fun flush() {
    flushJob?.cancel()
    flushJob = null
    if (!active) return
    if (isWatchingDirectory) {
      batch.drain().forEach(::emit)
    } else {
      if (fileFlags and FileObserver.MODIFY != 0) {
        emit(WatchChange(WatchEventType.MODIFIED, uri, false, null, null))
      }
      fileFlags = 0
    }
  }

  private fun emit(change: WatchChange) {
    if (allowedTypes != null && change.type !in allowedTypes) return
    for (listener in listeners.toList()) listener(change)
  }

  private companion object {
    const val DEFAULT_DEBOUNCE_MS = 100.0
    const val WATCHER_MEMORY_SIZE = 8L * 1024
  }
}
