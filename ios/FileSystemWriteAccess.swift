/// How `FileSystemFileIO.withFile(_:writing:intermediates:_:)` opens a file.
/// Every case creates a missing file; they differ in what happens to an
/// existing one.
enum FileSystemWriteAccess {
  /// Discard the existing contents before the operation runs.
  case truncate
  /// Keep the existing contents; every write lands at the end.
  case append
  /// Create a new empty file; an existing file fails with `alreadyExists`.
  case createExclusive
}
