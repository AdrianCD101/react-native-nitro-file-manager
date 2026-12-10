import Darwin
import Foundation

extension EntryInfo {
  /// `basename` is the decoded last component, empty at `/`, as on the entry objects.
  init(url: URL, metadata: stat?, isDirectory: Bool, type: String?) {
    self.init(
      uri: url.absoluteString,
      basename: url.path == "/" ? "" : url.lastPathComponent,
      exists: metadata != nil,
      isDirectory: isDirectory,
      size: isDirectory ? nil : metadata.map { Double($0.st_size) },
      type: isDirectory ? nil : type,
      modificationTime: metadata?.fileSystemModificationTime
    )
  }
}
