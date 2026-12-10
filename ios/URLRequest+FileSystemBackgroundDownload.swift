import Foundation

extension URLRequest {
  /// `allowMetered` false keeps it off cellular and expensive networks until an unmetered one.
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
