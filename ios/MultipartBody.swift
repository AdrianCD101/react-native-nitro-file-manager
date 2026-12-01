import Foundation

/// A `multipart/form-data` body written to a temporary file, so URLSession streams it from disk
/// instead of holding the source in memory: text fields first in key order, then the file part.
struct MultipartBody {
  /// The file holding the body. Its owner removes it when the upload settles.
  let url: URL
  /// The `Content-Type` header, with the boundary.
  let contentType: String

  /// Writes the body for `file` into `output`, by default a new temporary file. `beforeRead` runs
  /// before each 64 KiB chunk, so a stop lands soon.
  static func write(
    file: URL, fileName: String, fileContentType: String, fieldName: String, fields: [String: String],
    beforeRead: () throws -> Void,
    into output: URL = FileManager.default.temporaryDirectory.appendingPathComponent("nfm-upload-\(UUID().uuidString).multipart")
  ) throws -> MultipartBody {
    let boundary = "NitroFileManager-\(UUID().uuidString)"
    guard FileManager.default.createFile(atPath: output.path, contents: nil),
      let handle = try? FileHandle(forWritingTo: output) else {
      throw FileSystemError(.ioError, "Cannot create the multipart body file")
    }
    do {
      defer { try? handle.close() }
      for (name, value) in fields.sorted(by: { $0.key < $1.key }) {
        try handle.write(contentsOf: Data(
          "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(escape(name))\"\r\n\r\n\(value)\r\n".utf8))
      }
      try handle.write(contentsOf: Data((
        "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(escape(fieldName))\"; "
        + "filename=\"\(escape(fileName))\"\r\nContent-Type: \(headerValue(fileContentType))\r\n\r\n").utf8))
      try FileSystemFileIO.forEachChunk(file, beforeRead: beforeRead) { chunk in
        try handle.write(contentsOf: Data(chunk))
      }
      try handle.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
    } catch {
      try? FileManager.default.removeItem(at: output)
      throw FileSystemError.convert(error)
    }
    return MultipartBody(url: output, contentType: "multipart/form-data; boundary=\(boundary)")
  }

  /// A quoted-string parameter value that cannot end the quotes or add a header line: CR, LF and
  /// `"` become `%0D`, `%0A` and `%22`, as OkHttp writes them on Android.
  private static func escape(_ value: String) -> String {
    value.replacingOccurrences(of: "\r", with: "%0D")
      .replacingOccurrences(of: "\n", with: "%0A")
      .replacingOccurrences(of: "\"", with: "%22")
  }

  /// A header value with any CR or LF removed, so it stays one header line.
  private static func headerValue(_ value: String) -> String {
    value.filter { $0 != "\r" && $0 != "\n" }
  }
}
