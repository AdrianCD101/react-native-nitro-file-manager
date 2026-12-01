import Foundation

extension URLRequest {
  /// A request for an absolute `http` or `https` URL with the caller's headers.
  /// - Throws: `invalidArgument` for anything else.
  static func fileSystemTransfer(_ url: String, headers: [String: String]?) throws -> URLRequest {
    guard let parsed = URL(string: url), let scheme = parsed.scheme?.lowercased(),
      scheme == "http" || scheme == "https", parsed.host?.isEmpty == false else {
      throw FileSystemError(.invalidArgument, "Expected an absolute http or https URL")
    }
    var request = URLRequest(url: parsed)
    for (name, value) in headers ?? [:] {
      request.setValue(value, forHTTPHeaderField: name)
    }
    return request
  }
}
