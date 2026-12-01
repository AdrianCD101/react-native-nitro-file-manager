import Darwin
import Foundation

/// Open Publish's destination under Documents. An existing folder must be a real directory.
enum PublishDirectory {
  /// Pins Documents and the optional real subdirectory for the duration of `operation`.
  static func withDirectory<T>(
    folder: String?, _ operation: (URL, FileSystemDescriptor) throws -> T
  ) throws -> T {
    let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let root = FileSystemDescriptor(rawValue: Darwin.open(documents.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW))
    guard root.rawValue >= 0 else { throw FileSystemError.posix("Open Publish Documents directory") }
    defer { try? root.close() }
    guard let folder else { return try operation(documents, root) }

    // Resolve the folder from the pinned Documents descriptor, never through an absolute path.
    if mkdirat(root.rawValue, folder, mode_t(0o700)) != 0 && errno != EEXIST {
      throw FileSystemError.posix("Create Publish folder")
    }
    var metadata = stat()
    guard fstatat(root.rawValue, folder, &metadata, AT_SYMLINK_NOFOLLOW) == 0 else {
      throw FileSystemError.posix("Inspect Publish folder")
    }
    try FileSystemDirectoryIO.requireDirectory(metadata)
    // O_NOFOLLOW also rejects a symlink swapped in after the type check.
    let directory = try FileSystemDirectoryIO.openDirectory(in: root, named: folder)
    defer { try? directory.close() }
    return try operation(documents.appendingPathComponent(folder, isDirectory: true), directory)
  }
}
