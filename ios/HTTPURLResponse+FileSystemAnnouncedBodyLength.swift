import Foundation

extension HTTPURLResponse {
  /// The body length `Content-Length` announced, when the bytes URLSession hands over are the bytes
  /// the server sent: nil without one, for a status that carries no body, and for a
  /// `Content-Encoding` URLSession decodes into another length. URLSession can end a reply whose
  /// connection closed before this many bytes without an error, so a body shorter than it was cut.
  var fileSystemAnnouncedBodyLength: Int64? {
    guard expectedContentLength >= 0, statusCode >= 200, statusCode != 204, statusCode != 304 else { return nil }
    let encoding = (value(forHTTPHeaderField: "Content-Encoding") ?? "").trimmingCharacters(in: .whitespaces)
    guard encoding.isEmpty || encoding.lowercased() == "identity" else { return nil }
    return expectedContentLength
  }
}
