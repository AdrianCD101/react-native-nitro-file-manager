import Darwin
import Foundation

/// Touch the entry directly, without requiring read access to its parent. A leaf
/// symlink is touched rather than followed, as with the previous descriptor path.
enum FileSystemTouch {
  /// The latest instant a JS `Date` holds, in milliseconds since the epoch.
  private static let maxDateMilliseconds: Double = 8_640_000_000_000_000

  /// Sets the modification time of the entry at `url` to `milliseconds` since the epoch.
  ///
  /// - Throws: `invalidArgument` for NaN, an infinity, a time before 1970 (Android cannot set
  ///   one, ADR-0029) or past the latest `Date`, checked before the conversion to `Int` can
  ///   trap; a POSIX error from `utimensat` otherwise.
  static func touch(_ url: URL, milliseconds: Double) throws {
    guard milliseconds.isFinite, milliseconds >= 0, milliseconds <= maxDateMilliseconds else {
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
