import Foundation

/// A URL and its access owner travel together, including across asynchronous work.
struct FileSystemAccessSnapshot: @unchecked Sendable {
  let url: URL
  let lease: FileSystemAccessLease?

  init(_ url: URL, lease: FileSystemAccessLease? = nil) {
    self.url = url
    self.lease = lease ?? FileSystemScopedRoots.shared.lease(containing: url)
  }

  /// A snapshot that holds no lease, even when a live one covers `url`. For an owner
  /// that has given its lease up and must not pick one up again.
  init(unleased url: URL) {
    self.url = url
    lease = nil
  }

  func at(_ url: URL) -> FileSystemAccessSnapshot {
    let descendant = (try? FileSystemPath.relative(url, to: self.url)) != nil
    return FileSystemAccessSnapshot(url, lease: descendant || lease?.contains(url) == true ? lease : nil)
  }

  func relocated(to destination: FileSystemAccessSnapshot, identity: FileSystemMoveIdentity) -> FileSystemAccessSnapshot {
    // Destination ownership wins even for an in-volume rename across two grants.
    // Do not retarget the source's global index entry over that valid ancestor.
    if destination.lease != nil { return destination }
    switch identity {
    case .replaced:
      // A copied file has a new identity. Its source scope cannot authorize it.
      return destination
    case .preserved:
      lease?.relocateRoot(from: url, to: destination.url)
      guard let lease, lease.contains(destination.url) else { return destination }
      return FileSystemAccessSnapshot(destination.url, lease: lease)
    }
  }

  func withAccess<T>(_ work: (URL) throws -> T) throws -> T {
    try withExtendedLifetime(self) {
      do {
        if lease != nil { return try work(url) }
        let started = url.startAccessingSecurityScopedResource()
        defer { if started { url.stopAccessingSecurityScopedResource() } }
        return try work(url)
      } catch {
        throw FileSystemError.convert(error)
      }
    }
  }
}
