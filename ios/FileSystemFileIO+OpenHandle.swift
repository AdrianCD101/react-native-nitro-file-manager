import Foundation
import Darwin

extension FileSystemFileIO {
  /// Never creates a file; every mode starts at byte zero except `append`, which writes at the end.
  static func openHandle(_ url: URL, mode: FileOpenMode) throws -> FileSystemDescriptor {
    let writing = mode != .read
    let access: Int32
    switch mode {
    case .read: access = O_RDONLY
    case .write, .truncate: access = O_WRONLY
    case .readwrite: access = O_RDWR
    case .append: access = O_WRONLY | O_APPEND
    }
    let descriptor = try FileSystemDirectIO.openFile(url, flags: access)
    do {
      if writing { try requireWritable(descriptor) }
      if mode == .truncate && ftruncate(descriptor.rawValue, 0) != 0 {
        throw FileSystemError.posix("Truncate file")
      }
      if mode == .append && lseek(descriptor.rawValue, 0, SEEK_END) < 0 {
        throw FileSystemError.posix("Seek to end of file")
      }
    } catch {
      try? descriptor.close()
      throw error
    }
    return descriptor
  }
}
