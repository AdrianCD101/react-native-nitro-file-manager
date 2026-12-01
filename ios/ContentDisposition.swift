import Foundation

/// The file name a `Content-Disposition` header gives: `filename*` (RFC 5987) wins over `filename`.
enum ContentDisposition {
  static func fileName(_ header: String?) -> String? {
    guard let header else { return nil }
    let values = parameters(Array(header))
    if let extended = values["filename*"].flatMap(decodeExtended), !extended.isEmpty { return extended }
    guard let plain = values["filename"], !plain.isEmpty else { return nil }
    return plain
  }

  /// Parameters after the disposition type, by lowercase name; the first of a repeated name wins.
  private static func parameters(_ header: [Character]) -> [String: String] {
    var result: [String: String] = [:]
    var cursor = header.firstIndex(of: ";")
    while let start = cursor, let equals = header[(start + 1)...].firstIndex(of: "=") {
      let name = String(header[(start + 1)..<equals]).trimmingCharacters(in: .whitespaces).lowercased()
      let (value, end) = parameterValue(header, from: equals + 1)
      if result[name] == nil { result[name] = value }
      cursor = end < header.count ? header[end...].firstIndex(of: ";") : nil
    }
    return result
  }

  /// A token or quoted string starting at `start`, and the index just past it.
  private static func parameterValue(_ header: [Character], from start: Int) -> (String, Int) {
    var cursor = start
    while cursor < header.count, header[cursor] == " " { cursor += 1 }
    guard cursor < header.count, header[cursor] == "\"" else {
      let end = header[cursor...].firstIndex(of: ";") ?? header.count
      return (String(header[cursor..<end]).trimmingCharacters(in: .whitespaces), end)
    }
    var text = ""
    cursor += 1
    while cursor < header.count, header[cursor] != "\"" {
      if header[cursor] == "\\", cursor + 1 < header.count { cursor += 1 }
      text.append(header[cursor])
      cursor += 1
    }
    return (text, cursor)
  }

  /// `charset'language'percent-encoded`; nil when malformed or in an unsupported charset.
  private static func decodeExtended(_ value: String) -> String? {
    let parts = value.split(separator: "'", maxSplits: 2, omittingEmptySubsequences: false)
    guard parts.count == 3, let bytes = percentDecoded(String(parts[2])) else { return nil }
    switch parts[0].lowercased() {
    case "utf-8": return String(bytes: bytes, encoding: .utf8)
    case "iso-8859-1": return String(bytes: bytes, encoding: .isoLatin1)
    default: return nil
    }
  }

  private static func percentDecoded(_ text: String) -> [UInt8]? {
    let input = Array(text.utf8)
    var bytes: [UInt8] = []
    var index = 0
    while index < input.count {
      guard input[index] == UInt8(ascii: "%") else {
        bytes.append(input[index])
        index += 1
        continue
      }
      guard index + 2 < input.count,
        let byte = UInt8(String(decoding: input[(index + 1)...(index + 2)], as: UTF8.self), radix: 16) else { return nil }
      bytes.append(byte)
      index += 3
    }
    return bytes
  }
}
