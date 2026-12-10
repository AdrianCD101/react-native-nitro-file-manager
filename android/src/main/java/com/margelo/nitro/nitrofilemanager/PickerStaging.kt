package com.margelo.nitro.nitrofilemanager

/** Imports survive React reloads; only abandoned staging is swept, never published copies. */
internal object PickerStaging {
  private val active = mutableSetOf<String>()
  private val lock = Any()
  private val idPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

  fun reserve(): String = synchronized(lock) {
    val id = PickerToken.createId()
    check(active.add(id))
    id
  }

  fun finish(id: String) { synchronized(lock) { active.remove(id) } }

  fun sweep(paths: PickerCachePaths) {
    val entries = paths.staging.listFiles() ?: return
    for (entry in entries) {
      if (!idPattern.matches(entry.name)) continue
      val claimed = synchronized(lock) { active.add(entry.name) }
      if (!claimed) continue
      try { paths.cleanupQuietly(entry) } finally { finish(entry.name) }
    }
  }
}
