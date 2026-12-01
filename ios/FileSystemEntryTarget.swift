import Foundation

/// Entry kind plus an immutable access-owning snapshot, captured at the boundary.
struct FileSystemEntryTarget: @unchecked Sendable {
  let snapshot: FileSystemAccessSnapshot
  let isDirectory: Bool
  var url: URL { snapshot.url }

  init(snapshot: FileSystemAccessSnapshot, isDirectory: Bool) {
    self.snapshot = snapshot
    self.isDirectory = isDirectory
  }

  init(url: URL, isDirectory: Bool) {
    self.init(snapshot: FileSystemAccessSnapshot(url), isDirectory: isDirectory)
  }
}
