import Foundation

extension FileSystemAccessSnapshot {
  /// The one-shot test hold sits inside the snapshot's normal retained access lifetime.
  func withReadAccess<T>(_ work: (URL) throws -> T) throws -> T {
    try withAccess { url in
      try SnapshotReadHoldSeams.shared.pass(url, retainingAccess: lease?.hasAccess == true)
      return try work(url)
    }
  }
}
