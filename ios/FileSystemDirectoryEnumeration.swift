import Darwin
import Foundation

/// One descriptor walk shared by object listings, metadata snapshots and size totals.
enum FileSystemDirectoryEnumeration {
  /// Visit regular files and directories with their no-follow stat record. Vanished children are skipped.
  /// `afterEntry` runs after every enumerated name, including skipped ones, so a request can stop between entries.
  static func mapChildren<T>(of url: URL, afterEntry: () throws -> Void = {}, _ transform: (String, stat) throws -> T) throws -> [T] {
    let directory = try FileSystemDirectIO.openDirectory(url)
    defer { try? directory.close() }
    var results: [T] = []
    for name in try FileSystemDirectoryIO.childNames(of: directory) {
      if let value = try metadata(of: name, in: directory), value.fileSystemIsDirectory || value.fileSystemIsRegular {
        results.append(try transform(name, value))
      }
      try afterEntry()
    }
    return results
  }

  /// The child's no-follow stat record, or nil when it vanished after enumeration.
  private static func metadata(of name: String, in directory: FileSystemDescriptor) throws -> stat? {
    var value = stat()
    guard fstatat(directory.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
      if errno == ENOENT { return nil }
      throw FileSystemError.posix("Read child metadata")
    }
    return value
  }
}
