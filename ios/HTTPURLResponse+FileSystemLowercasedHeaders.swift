import Foundation

extension HTTPURLResponse {
  /// Response headers with lowercase names; Foundation already joins a repeated header's values.
  var fileSystemLowercasedHeaders: [String: String] {
    var headers: [String: String] = [:]
    for (name, value) in allHeaderFields {
      guard let name = name as? String else { continue }
      headers[name.lowercased()] = value as? String ?? String(describing: value)
    }
    return headers
  }
}
