import Foundation

extension HTTPURLResponse {
  /// `Content-Disposition`, then the final URL's last segment, then `download`. A slash becomes `_`
  /// and NUL is dropped, so it stays one component in its Unicode form.
  var fileSystemDownloadName: String {
    var name = ContentDisposition.fileName(value(forHTTPHeaderField: "Content-Disposition")) ?? ""
    if name.isEmpty, let last = url?.lastPathComponent, last != "/" { name = last }
    name = name.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "\0", with: "")
    return name.isEmpty || name == "." || name == ".." ? "download" : name
  }
}
