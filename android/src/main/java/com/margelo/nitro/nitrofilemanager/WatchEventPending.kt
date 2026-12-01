package com.margelo.nitro.nitrofilemanager

/** Merged inotify state for one child during a directory watch debounce window. */
internal class WatchEventPending(var flags: Int, var isDirectory: Boolean)
