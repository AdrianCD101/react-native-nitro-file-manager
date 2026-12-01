import Foundation

/// Everything one download knows before its request goes out.
struct DownloadPlan {
  /// The GET request with the caller's headers.
  let request: URLRequest
  /// The caller's headers as given, kept for resume data.
  let headers: [String: String]
  let overwrite: Bool
  let resumable: Bool
  let target: DownloadTarget
}
