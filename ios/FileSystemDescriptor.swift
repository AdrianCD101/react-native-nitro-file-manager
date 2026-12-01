import Darwin

/// An open POSIX file descriptor. Wrapping the raw `Int32` keeps descriptors
/// distinct from byte counts, open flags, and `errno` values at call sites.
/// Ownership is by convention: whoever receives a descriptor from an `open*`
/// call closes it.
struct FileSystemDescriptor {
  /// The kernel descriptor number passed to Darwin syscalls.
  let rawValue: Int32

  /// Close the descriptor. Fails with the mapped POSIX error, which matters
  /// after writes because `close` is where some filesystems report them.
  func close() throws {
    guard Darwin.close(rawValue) == 0 else { throw FileSystemError.posix("Close file") }
  }
}
