package com.margelo.nitro.nitrofilemanager

/** Keeps the request failure primary while appending cleanup diagnostics. */
internal fun FileSystemException.appendingCleanupFailure(cleanup: Throwable, label: String): FileSystemException =
  FileSystemException(code, "$detail; $label: ${FileSystemException.convert(cleanup)}", this)
