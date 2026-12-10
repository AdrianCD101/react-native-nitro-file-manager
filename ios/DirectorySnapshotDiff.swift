struct DirectorySnapshotDiff {
  let created: [DirectorySnapshotChange]

  let deleted: [DirectorySnapshotChange]

  var isEmpty: Bool { created.isEmpty && deleted.isEmpty }
}
