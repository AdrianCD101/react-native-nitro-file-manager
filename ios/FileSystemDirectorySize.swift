import Foundation

/// Recursive logical file-byte totals using the same entry selection as directory listings.
enum FileSystemDirectorySize {
  private static let maximum: Int64 = 9_007_199_254_740_991

  /// Sum file lengths under `root` without allocating file contents.
  ///
  /// Each file counts at the size its parent's enumeration recorded; nothing is stat'ed
  /// twice. A file removed or replaced afterwards still counts at that size, so the
  /// total is a snapshot per directory, not of the whole tree. A directory that fails
  /// to enumerate rejects the call rather than returning a partial total. `afterEntry`
  /// runs after each enumerated child, so a request can stop the walk between entries.
  static func size(of root: URL, afterEntry: () throws -> Void) throws -> Double {
    var pending = [root]
    var total: Int64 = 0
    while let directory = pending.popLast() {
      let children = try FileSystemDirectoryEnumeration.mapChildren(of: directory, afterEntry: afterEntry) { name, metadata in
        (name: name, metadata: metadata)
      }
      for (name, metadata) in children {
        let isDirectory = metadata.fileSystemIsDirectory
        let url = try directory.fileSystemChild(name, isDirectory: isDirectory)
        if isDirectory {
          pending.append(url)
        } else {
          total = try adding(metadata.st_size, to: total)
        }
      }
    }
    return Double(total)
  }

  /// Keep the result exactly representable by the public JavaScript number.
  private static func adding(_ bytes: Int64, to total: Int64) throws -> Int64 {
    guard bytes >= 0 && bytes <= maximum - total else {
      throw FileSystemError(.ioError, "Calculate directory size: byte total exceeds the safe integer range")
    }
    return total + bytes
  }
}
