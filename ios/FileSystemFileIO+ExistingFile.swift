import Darwin
import Foundation

extension FileSystemFileIO {
  /// Existing-file writes need access to that file, not a readable parent folder.
  /// Open without O_TRUNC; type and bundle checks must precede modification.
  static func withExistingFile<T>(_ url: URL, writing access: FileSystemWriteAccess,
    _ operation: (FileSystemDescriptor) throws -> T) throws -> T {
    guard access != .createExclusive else { throw FileSystemError(.alreadyExists, "The file already exists") }
    let flags = O_WRONLY | (access == .append ? O_APPEND : 0)
    let descriptor = try FileSystemDirectIO.openFile(url, flags: flags)
    return try closing(descriptor) { descriptor in
      try requireWritable(descriptor)
      if access == .truncate && ftruncate(descriptor.rawValue, 0) != 0 {
        throw FileSystemError.posix("Truncate file")
      }
      return try operation(descriptor)
    }
  }
}
