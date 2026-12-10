/// Every case creates a missing file; they differ for an existing one.
enum FileSystemWriteAccess {
  case truncate
  /// Keep the existing contents; every write lands at the end.
  case append
  /// Create a new empty file; an existing file fails with `alreadyExists`.
  case createExclusive
}
