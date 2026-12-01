/// One immediate child of a directory, as reported by `FileSystemDirectoryIO.list(_:)`.
struct FileSystemDirectoryChild {
  /// The child name as stored in its parent directory.
  let name: String

  /// Whether the child is a directory.
  let isDirectory: Bool
}
