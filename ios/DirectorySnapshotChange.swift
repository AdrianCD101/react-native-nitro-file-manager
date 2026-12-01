/// A directory child added to or removed from a watcher snapshot.
struct DirectorySnapshotChange {
  /// The child name as stored in its parent directory.
  let name: String

  /// Whether the child is a directory.
  let isDirectory: Bool
}
