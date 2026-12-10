import Darwin

/// Whoever receives a descriptor from an `open*` call closes it.
struct FileSystemDescriptor {
  let rawValue: Int32

  /// `close` is where some filesystems report failed writes.
  func close() throws {
    guard Darwin.close(rawValue) == 0 else { throw FileSystemError.posix("Close file") }
  }
}
