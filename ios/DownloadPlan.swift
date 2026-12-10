import Foundation

struct DownloadPlan {
  let request: URLRequest
  /// The caller's headers as given, kept for resume data.
  let headers: [String: String]
  let overwrite: Bool
  let resumable: Bool
  let target: DownloadTarget
}
