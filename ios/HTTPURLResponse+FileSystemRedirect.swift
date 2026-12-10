import Foundation

extension HTTPURLResponse {
  /// Nil when the redirect leaves the origin, so the caller's headers and an upload's body never
  /// reach an origin the caller did not name (ADR-0042).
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

  private static func fileSystemPort(of url: URL) -> Int {
    url.port ?? (url.scheme?.lowercased() == "https" ? 443 : 80)
  }
}
