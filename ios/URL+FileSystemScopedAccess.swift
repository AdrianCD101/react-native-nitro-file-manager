import Foundation

extension URL {
  /// Retain a known access owner for this closure, or balance a temporary start
  /// for a scoped URL supplied directly. Async callers retain a snapshot instead.
  func withFileSystemAccess<T>(_ operation: () throws -> T) throws -> T {
    try FileSystemAccessSnapshot(self).withAccess { _ in try operation() }
  }
}
