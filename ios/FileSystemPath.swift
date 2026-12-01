import Foundation

enum FileSystemPath {
  /// Normalize the system's /var alias without resolving provider paths or doing I/O.
  static func key(_ url: URL) -> String {
    let path = url.standardizedFileURL.path
    if path == "/var" || path.hasPrefix("/var/") || path == "/tmp" || path.hasPrefix("/tmp/") {
      return "/private" + path
    }
    return path
  }

  static func relative(_ url: URL, to root: URL) throws -> String {
    let path = key(url)
    let base = key(root)
    if path == base { return "" }
    guard path.hasPrefix(base + "/") else {
      throw FileSystemError(.invalidPath, "The entry is outside its access root")
    }
    return String(path.dropFirst(base.count + 1))
  }

  static func child(_ relative: String, of root: URL, isDirectory: Bool) throws -> URL {
    var result = root
    if !relative.isEmpty {
      for component in relative.split(separator: "/", omittingEmptySubsequences: false) {
        try FileSystemEntryName.validate(String(component))
        result = try result.fileSystemChild(String(component), isDirectory: true)
      }
    }
    return URL(fileURLWithPath: result.path, isDirectory: isDirectory)
  }
}
