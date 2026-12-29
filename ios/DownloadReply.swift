import Foundation

/// What a 2xx download reply means for the partial file.
struct DownloadReply {
  /// The body continues the partial file's bytes rather than replacing them.
  let continues: Bool
  /// The whole file's length, counting kept bytes; nil when the server did not say.
  let total: Int64?
  let validator: String?

  /// `offset` is the partial file's length when the request asked for the rest of it, else 0.
  init(_ response: HTTPURLResponse, offset: Int64) throws {
    validator = Self.validator(of: response)
    guard response.statusCode == 206 else {
      continues = false
      total = response.expectedContentLength >= 0 ? response.expectedContentLength : nil
      return
    }
    guard offset > 0, let range = Self.contentRange(response), range.start == offset else {
      throw FileSystemError(.networkError, "The server sent a range the download did not ask for")
    }
    continues = true
    total = range.total
  }

  /// True when a 416 says the partial file of `offset` bytes already holds the whole file.
  static func isAlreadyComplete(_ response: HTTPURLResponse, offset: Int64) -> Bool {
    guard response.statusCode == 416, offset > 0,
      let value = response.value(forHTTPHeaderField: "Content-Range"), value.hasPrefix("bytes */") else { return false }
    return Int64(value.dropFirst("bytes */".count)) == offset
  }

  /// Some servers ignore `If-Range` and offer the rest of a file that has changed (ADR-0024).
  static func isOtherVersion(_ response: HTTPURLResponse, offset: Int64, validator: String?) -> Bool {
    guard offset > 0, let validator, response.statusCode == 206 || response.statusCode == 416,
      let current = response.value(forHTTPHeaderField: validator.hasPrefix("\"") ? "ETag" : "Last-Modified")
    else { return false }
    return current != validator
  }

  /// `bytes <start>-<end>/<total or *>`.
  static func contentRange(_ response: HTTPURLResponse) -> (start: Int64, total: Int64?)? {
    guard let value = response.value(forHTTPHeaderField: "Content-Range"), value.hasPrefix("bytes ") else { return nil }
    let parts = value.dropFirst("bytes ".count).split(separator: "/")
    guard parts.count == 2, let dash = parts[0].firstIndex(of: "-"), let start = Int64(parts[0][..<dash]) else { return nil }
    return (start, Int64(parts[1]))
  }

  /// `If-Range` needs a strong validator, so a weak `ETag` falls back to `Last-Modified`.
  private static func validator(of response: HTTPURLResponse) -> String? {
    if let tag = response.value(forHTTPHeaderField: "ETag"), tag.hasPrefix("\"") { return tag }
    return response.value(forHTTPHeaderField: "Last-Modified")
  }
}
