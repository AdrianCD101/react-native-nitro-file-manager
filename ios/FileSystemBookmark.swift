import Foundation

/// Security-scoped bookmark creation and resolution shared by picker registrations
/// and background-download destinations. Always called on a worker queue.
enum FileSystemBookmark {
  /// Create a bookmark for the lease's root, then prove the bookmark itself can
  /// reach `relativePath` before the caller commits anything durable. A verified
  /// acquisition is shared with the live lease so both owners release together.
  /// iOS document-provider bookmarks use minimalBookmark; the macOS-only
  /// withSecurityScope creation option must not be used on iOS.
  static func capture(root lease: FileSystemAccessLease, relativePath: String, entryIsDirectory: Bool,
    denied message: String) throws -> Data {
    let bookmark = try lease.root.bookmarkData(options: .minimalBookmark,
      includingResourceValuesForKeys: nil, relativeTo: nil)
    var stale = false
    let resolved = try URL(resolvingBookmarkData: bookmark, options: .withoutUI,
      relativeTo: nil, bookmarkDataIsStale: &stale)
    let verification = FileSystemAccessLease(root: resolved, isDirectory: lease.isDirectory, id: lease.id)
    let entry = try FileSystemPath.child(relativePath, of: resolved, isDirectory: entryIsDirectory)
    try FileSystemEntryAccess.verify(FileSystemAccessSnapshot(entry, lease: verification), isDirectory: entryIsDirectory)
    guard verification.started else { throw FileSystemError(.permissionDenied, message) }
    lease.adoptVerifiedAccess(verification)
    return bookmark
  }

  /// Resolve a bookmark and acquire (or rejoin) the process-wide lease for its root.
  /// `isStale` asks the caller to refresh the stored bookmark data from `root`.
  static func resolve(_ bookmark: Data, id: String, isDirectory: Bool)
    throws -> (root: URL, lease: FileSystemAccessLease, isStale: Bool) {
    var stale = false
    let root = try URL(resolvingBookmarkData: bookmark, options: .withoutUI,
      relativeTo: nil, bookmarkDataIsStale: &stale)
    let lease = FileSystemScopedRoots.shared.acquire(root, isDirectory: isDirectory, id: id)
    return (root, lease, stale)
  }
}
