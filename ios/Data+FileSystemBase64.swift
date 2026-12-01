import Foundation

extension Data {
  /// Decode standard-alphabet base64. ASCII whitespace is ignored and padding is
  /// optional; the URL-safe alphabet, stray characters, content after padding,
  /// and impossible lengths are rejected with `invalidArgument`.
  init(fileSystemBase64 string: String) throws {
    var compact = String()
    compact.reserveCapacity(string.utf8.count)
    for scalar in string.unicodeScalars where !scalar.properties.isWhitespace {
      compact.unicodeScalars.append(scalar)
    }
    let remainder = compact.utf8.count % 4
    if remainder == 1 { throw FileSystemError(.invalidArgument, "Base64 input has an impossible length") }
    if remainder > 0 { compact += String(repeating: "=", count: 4 - remainder) }
    guard let data = Data(base64Encoded: compact) else {
      throw FileSystemError(.invalidArgument, "Base64 input is not valid")
    }
    self = data
  }
}
