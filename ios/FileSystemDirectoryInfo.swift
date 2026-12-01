import Foundation
import UniformTypeIdentifiers

/// Immediate-child metadata without constructing HybridObjects or reading each child twice.
enum FileSystemDirectoryInfo {
  /// Keep descriptor enumeration's selection, URI spelling, and timestamp precision.
  static func list(_ url: URL, afterEntry: () throws -> Void) throws -> [EntryInfo] {
    try FileSystemDirectoryEnumeration.mapChildren(of: url, afterEntry: afterEntry) { name, metadata in
      let isDirectory = metadata.fileSystemIsDirectory
      let child = try url.fileSystemChild(name, isDirectory: isDirectory)
      let type = isDirectory ? nil : UTType(filenameExtension: child.pathExtension)?.preferredMIMEType
      return EntryInfo(url: child, metadata: metadata, isDirectory: isDirectory, type: type)
    }
  }
}
