enum FileSystemEntryName {
  /// Accept exactly one path component: no separators, dot segments, or control characters.
  static func validate(_ name: String) throws {
    guard !name.isEmpty, name != ".", name != ".." else {
      throw FileSystemError(.invalidPath, "Entry name must be a single non-dot path component")
    }
    guard !name.contains("/"),
      !name.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 }) else {
      throw FileSystemError(.invalidPath, "Entry name must not contain separators or control characters")
    }
  }
}
