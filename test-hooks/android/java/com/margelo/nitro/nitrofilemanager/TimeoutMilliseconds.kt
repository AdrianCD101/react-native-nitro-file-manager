package com.margelo.nitro.nitrofilemanager

internal fun timeoutMilliseconds(value: Double): Long {
  if (!value.isFinite() || value <= 0) {
    throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "timeoutMs must be a positive number")
  }
  return value.toLong()
}
