package com.margelo.nitro.nitrofilemanager

/** Validation for byte offsets and lengths that arrive from JS as `Double`. */
object FileSystemByteCount {
  /** The largest integer JS represents exactly (`Number.MAX_SAFE_INTEGER`). */
  private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991.0

  /**
   * Convert a JS number into a nonnegative byte count. Rejects NaN, infinities,
   * fractions, negatives, and values above the safe-integer range with
   * `invalidArgument`, so callers never see a rounded or wrapped position.
   * [name] is the parameter name quoted in the error message.
   */
  fun parse(value: Double, name: String): Long {
    if (!value.isFinite()) throw invalid("$name must be a finite number")
    if (value < 0) throw invalid("$name must not be negative")
    if (value != Math.floor(value)) throw invalid("$name must be an integer")
    if (value > MAX_SAFE_INTEGER) throw invalid("$name exceeds the safe integer range")
    return value.toLong()
  }

  private fun invalid(message: String) = FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, message)
}
