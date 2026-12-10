import Foundation

extension HTTPURLResponse {
  /// Nil without `Content-Length`, for a bodiless status, or for an encoding URLSession decodes.
  /// URLSession can end a cut reply without an error, so a body shorter than this was cut.
  var fileSystemAnnouncedBodyLength: Int64? {
    guard expectedContentLength >= 0, statusCode >= 200, statusCode != 204, statusCode != 304 else { return nil }
    let encoding = (value(forHTTPHeaderField: "Content-Encoding") ?? "").trimmingCharacters(in: .whitespaces)
    guard encoding.isEmpty || encoding.lowercased() == "identity" else { return nil }
    return expectedContentLength
  }
}
