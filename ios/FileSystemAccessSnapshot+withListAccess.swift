import Foundation

extension FileSystemAccessSnapshot {
  /// The test hold sits inside the retained access, before enumeration, so children come after.
  func withListAccess<T>(_ work: (URL) throws -> T) throws -> T {
    try withAccess { url in
      try ScopedHoldSeams.directoryList.pass(url, access: lease?.hasAccess == true)
      return try work(url)
    }
  }
}
