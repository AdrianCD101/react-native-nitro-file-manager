import Foundation

extension FileSystemAccessSnapshot {
  /// Directory-list access. The one-shot test hold sits inside the snapshot's normal retained
  /// access lifetime, before enumeration, so listed children are built after it releases.
  func withListAccess<T>(_ work: (URL) throws -> T) throws -> T {
    try withAccess { url in
      try ScopedHoldSeams.directoryList.pass(url, access: lease?.hasAccess == true)
      return try work(url)
    }
  }
}
