import Foundation

extension HTTPURLResponse {
  /// Nil when the redirect leaves the origin, so the caller's headers and an upload's body never
  /// reach an origin the caller did not name (ADR-0042).
  func fileSystemFollowUp(_ proposed: URLRequest) -> URLRequest? {
    fileSystemStaysInOrigin(proposed) ? proposed : nil
  }

  /// Another origin gets `headers` in place of the caller's; nil from `https` to `http` (ADR-0042).
  func fileSystemFollowUp(_ proposed: URLRequest, headersForOtherOrigin headers: [String: String]) -> URLRequest? {
    if fileSystemStaysInOrigin(proposed) { return proposed }
    guard let target = proposed.url, let scheme = target.scheme?.lowercased(),
      scheme == "https" || (scheme == "http" && url?.scheme?.lowercased() == "http")
    else { return nil }
    // A new request, because setting `allHTTPHeaderFields` on `proposed` merges with the caller's.
    var request = URLRequest(url: target)
    request.allHTTPHeaderFields = headers
    return request
  }

  private func fileSystemStaysInOrigin(_ proposed: URLRequest) -> Bool {
    guard let from = url, let target = proposed.url,
      let fromScheme = from.scheme?.lowercased(), let targetScheme = target.scheme?.lowercased(),
      let fromHost = from.host?.lowercased(), let targetHost = target.host?.lowercased()
    else { return false }
    return fromScheme == targetScheme && fromHost == targetHost
      && Self.fileSystemPort(of: from) == Self.fileSystemPort(of: target)
  }

  private static func fileSystemPort(of url: URL) -> Int {
    url.port ?? (url.scheme?.lowercased() == "https" ? 443 : 80)
  }
}
