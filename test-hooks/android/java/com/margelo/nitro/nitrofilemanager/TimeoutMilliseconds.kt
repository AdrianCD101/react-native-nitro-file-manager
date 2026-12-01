package com.margelo.nitro.nitrofilemanager

/** Convert a positive finite JS timeout to integral milliseconds. */
internal fun timeoutMilliseconds(value: Double): Long {
  if (!value.isFinite() || value <= 0) {
    throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "timeoutMs must be a positive number")
  }
  return value.toLong()
}
