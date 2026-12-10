package com.margelo.nitro.nitrofilemanager

/** Validation for byte offsets and lengths that arrive from JS as `Double`. */
object FileSystemByteCount {
  private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991.0

  /** Only safe nonnegative integers pass, so no caller sees a rounded or wrapped position. */
  fun parse(value: Double, name: String): Long {
    if (!value.isFinite()) throw invalid("$name must be a finite number")
    if (value < 0) throw invalid("$name must not be negative")
    if (value != Math.floor(value)) throw invalid("$name must be an integer")
    if (value > MAX_SAFE_INTEGER) throw invalid("$name exceeds the safe integer range")
    return value.toLong()
  }

  private fun invalid(message: String) = FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, message)
}
