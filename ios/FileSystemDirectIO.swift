import Darwin
import Foundation

/// Open/stat a granted entry itself. A single-file/folder security scope does not
/// necessarily permit opening its parent for enumeration. Namespace mutations
/// still use parent descriptors and require the provider's corresponding rights.
enum FileSystemDirectIO {
  static func metadata(_ url: URL) throws -> stat {
    guard url.path != "/" else { throw FileSystemError(.isADirectory, "The filesystem root is not supported") }
    var value = stat()
    guard lstat(path(url), &value) == 0 else { throw FileSystemError.posix("Read entry metadata") }
    return value
  }

  static func openFile(_ url: URL, flags: Int32) throws -> FileSystemDescriptor {
    try FileSystemFileIO.requireRegular(metadata(url))
    let descriptor = Darwin.open(path(url), flags | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
    guard descriptor >= 0 else { throw FileSystemError.posix("Open file") }
    do {
      var value = stat()
      guard fstat(descriptor, &value) == 0 else { throw FileSystemError.posix("Inspect open file") }
      try FileSystemFileIO.requireRegular(value)
    } catch {
      Darwin.close(descriptor)
      throw error
    }
    return FileSystemDescriptor(rawValue: descriptor)
  }

  static func openDirectory(_ url: URL) throws -> FileSystemDescriptor {
    guard url.path != "/" else { throw FileSystemError(.isADirectory, "The filesystem root is not supported") }
    try FileSystemDirectoryIO.requireDirectory(metadata(url))
    let descriptor = Darwin.open(path(url), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard descriptor >= 0 else { throw FileSystemError.posix("Open directory") }
    return FileSystemDescriptor(rawValue: descriptor)
  }

  private static func path(_ url: URL) -> String {
    let path = url.path
    return path != "/" && path.hasSuffix("/") ? String(path.dropLast()) : path
  }
}
