import Foundation

extension HTTPURLResponse {
  /// The request that follows this redirect reply, or nil when it leaves the origin.
  ///
  /// A transfer stops at a redirect to another scheme, host or port, and this reply is then its
  /// reply, so the caller's headers and an upload's body never reach an origin the caller did
  /// not name (ADR-0042).
  /// - Parameter proposed: The request URLSession built for the redirect.
  func fileSystemFollowUp(_ proposed: URLRequest) -> URLRequest? {
    guard let from = url, let target = proposed.url,
      let fromScheme = from.scheme?.lowercased(), let targetScheme = target.scheme?.lowercased(),
      let fromHost = from.host?.lowercased(), let targetHost = target.host?.lowercased(),
      fromScheme == targetScheme,
      fromHost == targetHost,
      Self.fileSystemPort(of: from) == Self.fileSystemPort(of: target)
    else { return nil }
    return proposed
  }

  /// The port `url` names, or its scheme's default.
  private static func fileSystemPort(of url: URL) -> Int {
    url.port ?? (url.scheme?.lowercased() == "https" ? 443 : 80)
  }
}
