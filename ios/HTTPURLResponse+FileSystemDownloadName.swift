import Foundation

extension HTTPURLResponse {
  /// The file name for a Directory download: `Content-Disposition`, then the last segment of the
  /// final URL's path, then `download`. A slash becomes `_` and NUL is dropped so the name stays
  /// one path component; its Unicode form is kept.
  var fileSystemDownloadName: String {
    var name = ContentDisposition.fileName(value(forHTTPHeaderField: "Content-Disposition")) ?? ""
    if name.isEmpty, let last = url?.lastPathComponent, last != "/" { name = last }
    name = name.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "\0", with: "")
    return name.isEmpty || name == "." || name == ".." ? "download" : name
  }
}
