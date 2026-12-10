package com.margelo.nitro.nitrofilemanager.unifiedfile

/** Times are milliseconds since the Unix epoch. */
data class EntryMetadata(
  /** Null for directories or when the size is unavailable. */
  val size: Long?,
  val modificationTime: Double?,
)
