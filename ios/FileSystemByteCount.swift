import Foundation

/// Validation for byte offsets and lengths that arrive from JS as `Double`.
enum FileSystemByteCount {
  /// The largest integer JS represents exactly (`Number.MAX_SAFE_INTEGER`).
  private static let maxSafeInteger: Double = 9_007_199_254_740_991

  /// Convert a JS number into a nonnegative byte count. Rejects NaN, infinities,
  /// fractions, negatives, and values above the safe-integer range with
  /// `invalidArgument`, so callers never see a rounded or wrapped position.
  /// `name` is the parameter name quoted in the error message.
  static func parse(_ value: Double, describedAs name: String) throws -> Int {
    guard value.isFinite else {
      throw FileSystemError(.invalidArgument, "\(name) must be a finite number")
    }
    guard value >= 0 else {
      throw FileSystemError(.invalidArgument, "\(name) must not be negative")
    }
    guard value.rounded(.towardZero) == value else {
      throw FileSystemError(.invalidArgument, "\(name) must be an integer")
    }
    guard value <= maxSafeInteger else {
      throw FileSystemError(.invalidArgument, "\(name) exceeds the safe integer range")
    }
    return Int(value)
  }
}
