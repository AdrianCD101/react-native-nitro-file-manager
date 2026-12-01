import Foundation

extension URLRequest {
  /// A background download's GET request. `allowMetered` false keeps it off cellular and other
  /// expensive networks, so the system waits for an unmetered one.
  /// - Throws: `invalidArgument` for a URL that is not absolute `http` or `https`.
  static func fileSystemBackgroundDownload(
    _ url: String, headers: [String: String], allowMetered: Bool
  ) throws -> URLRequest {
    var request = try URLRequest.fileSystemTransfer(url, headers: headers)
    // Byte counts must be of the file itself, not of a compressed encoding of it.
    if request.value(forHTTPHeaderField: "Accept-Encoding") == nil {
      request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    }
    request.allowsCellularAccess = allowMetered
    request.allowsExpensiveNetworkAccess = allowMetered
    return request
  }
}
