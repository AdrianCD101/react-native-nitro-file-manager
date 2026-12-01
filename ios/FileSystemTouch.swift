import Darwin
import Foundation

/// Touch the entry directly, without requiring read access to its parent. A leaf
/// symlink is touched rather than followed, as with the previous descriptor path.
enum FileSystemTouch {
  static func touch(_ url: URL, milliseconds: Double) throws {
    let seconds = milliseconds / 1000
    let whole = floor(seconds)
    let time = timespec(tv_sec: Int(whole), tv_nsec: Int((seconds - whole) * 1_000_000_000))
    let times = [time, time]
    guard utimensat(AT_FDCWD, url.path, times, AT_SYMLINK_NOFOLLOW) == 0 else {
      throw FileSystemError.posix("Touch entry")
    }
  }
}
