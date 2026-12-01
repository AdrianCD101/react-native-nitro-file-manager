import Darwin
import Foundation

extension EntryInfo {
  /// Build a snapshot from an already captured location, stat record, and MIME provenance.
  init(url: URL, metadata: stat?, isDirectory: Bool, type: String?) {
    self.init(
      uri: url.absoluteString,
      exists: metadata != nil,
      isDirectory: isDirectory,
      size: isDirectory ? nil : metadata.map { Double($0.st_size) },
      type: isDirectory ? nil : type,
      modificationTime: metadata?.fileSystemModificationTime,
      creationTime: metadata?.fileSystemCreationTime
    )
  }
}
