import Foundation

extension FileSystemAccessSnapshot {
  /// The test hold sits inside both retained access lifetimes, before any relocation I/O.
  func withRelocationAccess<T>(from source: FileSystemAccessSnapshot, _ work: (URL) throws -> T) throws -> T {
    try withAccess { url in
      try ScopedHoldSeams.relocation.pass(
        source.url,
        access: RelocationHoldAccess(
          sourceAccess: source.lease?.hasAccess == true, destinationAccess: lease?.hasAccess == true))
      return try work(url)
    }
  }
}
