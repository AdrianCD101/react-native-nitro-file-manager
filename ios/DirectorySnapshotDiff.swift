/// Children newly present or absent between two directory snapshots.
struct DirectorySnapshotDiff {
  /// Children created since the earlier snapshot.
  let created: [DirectorySnapshotChange]

  /// Children deleted since the earlier snapshot.
  let deleted: [DirectorySnapshotChange]

  /// Whether both snapshots contain the same child names and kinds.
  var isEmpty: Bool { created.isEmpty && deleted.isEmpty }
}
