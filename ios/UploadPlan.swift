import Foundation

struct UploadPlan {
  /// The request with the caller's method and headers, without a body.
  let request: URLRequest
  let source: FileSystemAccessSnapshot
  /// The file part's or body's content type.
  let contentType: String
  let multipart: MultipartRequest?
}
