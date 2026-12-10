import Foundation

/// Survives process death until the outcome reaches JS. A source in an app container is stored
/// relative to it, so it still resolves after an app update moves the container.
struct StoredBackgroundUpload: Codable {
  static let currentVersion = 1

  var v = StoredBackgroundUpload.currentVersion
  let id: String
  let url: String
  let method: String
  let headers: [String: String]
  /// The source when it lies in one of the app's containers.
  let source: FileSystemSandboxLocation?
  let sourcePath: String
  /// The file part's filename in a multipart form.
  let fileName: String
  /// The file's content type: the whole body's, or the file part's in a multipart form.
  let fileContentType: String
  let form: BackgroundUploadForm?
  /// Unique per start, so a later start under the same id never shares a file or task with it.
  let snapshotName: String
  let allowMetered: Bool
  private var stateName = BackgroundUploadState.active.stringValue
  /// Nil until the snapshot is complete.
  var snapshotSize: Int64?
  /// Set with the snapshot; a multipart form's includes its boundary.
  var bodyContentType: String?
  /// The most body bytes a failed attempt sent: another attempt follows only one that sent more.
  var mostSent: Int64 = 0
  var status: Int?
  /// Names are lowercase.
  var responseHeaders: [String: String]?
  var errorCode: String?
  var errorMessage: String?

  private enum CodingKeys: String, CodingKey {
    case v, id, url, method, headers, source, sourcePath, fileName, fileContentType, form, snapshotName, allowMetered
    case snapshotSize, bodyContentType, mostSent, status, responseHeaders, errorCode, errorMessage
    case stateName = "state"
  }

  init(url: String, source: FileSystemAccessSnapshot, fileContentType: String, request: BackgroundUploadRequest) throws {
    guard !request.id.isEmpty else {
      throw FileSystemError(.invalidArgument, "A background upload needs a non-empty id")
    }
    id = request.id
    self.url = url
    method = (request.method ?? .post).stringValue
    headers = request.headers ?? [:]
    self.source = try? FileSystemSandboxLocation.capture(source.url)
    sourcePath = source.url.path
    fileName = source.url.lastPathComponent
    self.fileContentType = fileContentType
    form = request.multipart.map(BackgroundUploadForm.init)
    snapshotName = UUID().uuidString
    allowMetered = request.allowMetered ?? true
    // Builds the request once, so a bad URL rejects now and never while the app is not running.
    _ = try makeRequest()
  }

  var state: BackgroundUploadState {
    get { BackgroundUploadState(fromString: stateName) ?? .failed }
    set { stateName = newValue.stringValue }
  }

  var record: BackgroundUploadRecord { BackgroundUploadRecord(id: id, url: url, state: state) }

  var result: BackgroundUploadResult {
    BackgroundUploadResult(status: Double(status ?? 0), headers: responseHeaders ?? [:])
  }

  var storedError: FileSystemError {
    FileSystemError(
      FileSystemErrorCode(rawValue: errorCode ?? "") ?? .unknown, errorMessage ?? "The background upload failed")
  }

  func makeRequest() throws -> URLRequest {
    var request = try URLRequest.fileSystemTransfer(url, headers: headers)
    request.httpMethod = method
    if let bodyContentType { request.setValue(bodyContentType, forHTTPHeaderField: "Content-Type") }
    request.allowsCellularAccess = allowMetered
    request.allowsExpensiveNetworkAccess = allowMetered
    return request
  }

  /// Resolved where the app's container is now.
  func sourceSnapshot() throws -> FileSystemAccessSnapshot {
    FileSystemAccessSnapshot(try source?.resolve(isDirectory: false) ?? URL(fileURLWithPath: sourcePath))
  }
}
