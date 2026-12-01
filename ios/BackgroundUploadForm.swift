import Foundation

/// The multipart form a background upload's snapshot holds, with `upload`'s defaults applied:
/// each field as a text part in key order, then the file as the part `fieldName`.
struct BackgroundUploadForm: Codable {
  let fieldName: String
  let fields: [String: String]

  /// The form of a request's multipart options.
  init(_ multipart: MultipartRequest) {
    fieldName = multipart.fieldName ?? "file"
    fields = multipart.fields ?? [:]
  }
}
