import Foundation

/// Everything one upload knows before it starts.
struct UploadPlan {
  /// The request with the caller's method and headers, without a body.
  let request: URLRequest
  let source: FileSystemAccessSnapshot
  /// The file part's or body's content type.
  let contentType: String
  /// Present for a multipart body; absent for the file's bytes alone.
  let multipart: MultipartRequest?
}
