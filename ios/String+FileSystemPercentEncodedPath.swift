import Foundation

extension String {
  /// RFC 3986 `pchar` minus `;`, plus `/`: the set the JS `Paths` helpers and the
  /// Android encoder leave unescaped. `URLComponents.path` would also leave `;`
  /// raw, so the three encoders would otherwise spell one name differently.
  private static let fileSystemPathAllowed = Set(
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~!$&'()*+,:=@/".utf8
  )

  /// Percent-encode every UTF-8 byte outside the file-system path's allowed set with uppercase hex.
  var fileSystemPercentEncodedPath: String {
    var output = ""
    output.reserveCapacity(utf8.count)
    for byte in utf8 {
      if Self.fileSystemPathAllowed.contains(byte) {
        output.unicodeScalars.append(Unicode.Scalar(byte))
      } else {
        output += String(format: "%%%02X", byte)
      }
    }
    return output
  }
}
