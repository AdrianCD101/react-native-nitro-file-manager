import Foundation

/// `upload`'s defaults applied; fields are text parts in key order, then the file part.
struct BackgroundUploadForm: Codable {
  let fieldName: String
  let fields: [String: String]

  init(_ multipart: MultipartRequest) {
    fieldName = multipart.fieldName ?? "file"
    fields = multipart.fields ?? [:]
  }
}
