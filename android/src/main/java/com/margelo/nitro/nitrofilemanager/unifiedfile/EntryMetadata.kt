package com.margelo.nitro.nitrofilemanager.unifiedfile

/** Snapshot of an entry's attributes. Times are milliseconds since the Unix epoch. */
data class EntryMetadata(
  /** Byte length for files; null for directories or unavailable size metadata. */
  val size: Long?,
  val modificationTime: Double?,
)
