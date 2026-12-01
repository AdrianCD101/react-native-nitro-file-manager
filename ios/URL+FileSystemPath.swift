import Foundation

extension URL {
  /// Validate and normalize a local `file://` URI. Directory results end in `/`.
  static func makeFileSystemURL(_ uri: String, isDirectory: Bool = false) throws -> URL {
    guard let colon = uri.firstIndex(of: ":") else {
      throw FileSystemError(.invalidPath, "Expected an absolute file:// URI")
    }
    guard uri[..<colon].lowercased() == "file" else {
      throw FileSystemError(.unsupportedScheme, "Only local file:// URIs are supported")
    }
    let suffix = uri[uri.index(after: colon)...]
    guard suffix.hasPrefix("//"), !uri.contains("?"), !uri.contains("#"),
      !uri.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 }) else {
      throw FileSystemError(.invalidPath, "Invalid file URI")
    }
    let location = suffix.dropFirst(2)
    guard let slash = location.firstIndex(of: "/") else {
      throw FileSystemError(.invalidPath, "Expected an absolute file path")
    }
    let authority = location[..<slash]
    guard authority.isEmpty || authority.lowercased() == "localhost" else {
      throw FileSystemError(.invalidPath, "File authority must be empty or localhost")
    }
    let encoded = String(location[slash...])
    let bytes = Array(encoded.utf8)
    var index = 0
    while index < bytes.count {
      if bytes[index] == 37 {
        guard index + 2 < bytes.count,
          bytes[(index + 1)...(index + 2)].allSatisfy({
            (48...57).contains($0) || (65...70).contains($0) || (97...102).contains($0)
          }),
          let byte = UInt8(String(decoding: bytes[(index + 1)...(index + 2)], as: UTF8.self), radix: 16),
          byte != 0, byte != 47 else {
          throw FileSystemError(.invalidPath, "Invalid percent escape, encoded slash, or NUL")
        }
        index += 3
      } else {
        index += 1
      }
    }
    guard let path = encoded.removingPercentEncoding else {
      throw FileSystemError(.invalidPath, "Path is not valid UTF-8")
    }
    // Normalize lexically, not with standardizing/resolving APIs that may follow symlinks.
    var components: [Substring] = []
    for component in path.split(separator: "/") {
      if component == "." { continue }
      if component == ".." {
        if !components.isEmpty { components.removeLast() }
      } else {
        components.append(component)
      }
    }
    // fileURLWithPath can decompose Unicode; preserve the caller's code points.
    var result = URLComponents()
    result.scheme = "file"
    result.host = ""
    result.percentEncodedPath = ("/" + components.joined(separator: "/")
      + (isDirectory && !components.isEmpty ? "/" : "")).fileSystemPercentEncodedPath
    guard let url = result.url else {
      throw FileSystemError(.invalidPath, "Cannot construct file URI")
    }
    return url
  }

  /// Append one validated path component, preserving the parent's code points.
  func fileSystemChild(_ name: String, isDirectory: Bool) throws -> URL {
    var result = URLComponents()
    result.scheme = "file"
    result.host = ""
    let base = path == "/" ? "/" : path + "/"
    result.percentEncodedPath = (base + name + (isDirectory ? "/" : "")).fileSystemPercentEncodedPath
    guard let url = result.url else {
      throw FileSystemError(.invalidPath, "Cannot construct child URI")
    }
    return url
  }
}
