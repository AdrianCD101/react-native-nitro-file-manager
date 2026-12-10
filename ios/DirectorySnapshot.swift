import Foundation

/// A directory `DispatchSource` only says something changed; diffing snapshots says what.
struct DirectorySnapshot {
  static let empty = DirectorySnapshot(entries: [:])

  /// Child name to whether that child is a directory.
  private let entries: [String: Bool]

  private init(entries: [String: Bool]) {
    self.entries = entries
  }

  /// Keeps names exactly as stored and skips entries that are neither files nor directories.
  init(contentsOf url: URL) throws {
    var entries: [String: Bool] = [:]
    for child in try FileSystemDirectoryIO.list(url) {
      entries[child.name] = child.isDirectory
    }
    self.entries = entries
  }

  /// A child whose kind changed counts as deleted then created.
  func diff(to current: DirectorySnapshot) -> DirectorySnapshotDiff {
    var created: [DirectorySnapshotChange] = []
    var deleted: [DirectorySnapshotChange] = []
    for (name, isDirectory) in current.entries where entries[name] != isDirectory {
      created.append(DirectorySnapshotChange(name: name, isDirectory: isDirectory))
    }
    for (name, isDirectory) in entries where current.entries[name] != isDirectory {
      deleted.append(DirectorySnapshotChange(name: name, isDirectory: isDirectory))
    }
    return DirectorySnapshotDiff(created: created, deleted: deleted)
  }
}
