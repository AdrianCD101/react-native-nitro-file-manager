package com.margelo.nitro.nitrofilemanager

/** Resolve the original object so mutations and picker leases keep their identity. */
internal fun EntryReference.resolve(): HybridFileSystemEntrySpec {
  val direct = entry
  val owner = listing
  val position = index
  if (direct != null && owner == null && position == null) return direct
  if (direct == null && owner != null && position != null) return owner.resolve().entry(position)
  throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Invalid entry reference")
}

internal fun EntryReference.resolveFile(): HybridFileSpec = resolve() as? HybridFileSpec
  ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a file created by this library")
