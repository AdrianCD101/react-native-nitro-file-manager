import Darwin
import Foundation

/// Touch the entry directly, without requiring read access to its parent. A leaf
/// symlink is touched rather than followed, as with the previous descriptor path.
enum FileSystemTouch {
  /// The latest instant a JS `Date` holds, in milliseconds since the epoch.
  private static let latestMilliseconds: Double = 8_640_000_000_000_000

  /// Rejects NaN, infinities, times before 1970 (Android cannot set them) and times past the
  /// latest `Date` with `invalidArgument`, before the conversion to `Int` below can trap.
  static func touch(_ url: URL, milliseconds: Double) throws {
    guard milliseconds.isFinite, milliseconds >= 0, milliseconds <= latestMilliseconds else {
      throw FileSystemError(.invalidArgument, "modificationTime must be a finite number of milliseconds from 0 to 8.64e15")
    }
    let seconds = milliseconds / 1000
    let whole = floor(seconds)
    let time = timespec(tv_sec: Int(whole), tv_nsec: Int((seconds - whole) * 1_000_000_000))
    let times = [time, time]
    guard utimensat(AT_FDCWD, url.path, times, AT_SYMLINK_NOFOLLOW) == 0 else {
      throw FileSystemError.posix("Touch entry")
    }
  }
}
