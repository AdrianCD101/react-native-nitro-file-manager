import Foundation

extension String {
  /// RFC 3986 `pchar` minus `;`, plus `/`, as the JS `Paths` helpers and Android leave unescaped;
  /// `URLComponents.path` would leave `;` raw and spell one name differently.
  private static let fileSystemPathAllowed = Set(
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~!$&'()*+,:=@/".utf8
  )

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
