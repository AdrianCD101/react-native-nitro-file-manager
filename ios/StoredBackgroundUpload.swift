import Foundation

/// What the library keeps on disk for one background upload until its outcome reaches JS: the
/// request, where the source is, the snapshot's size and content type once it is complete, and
/// the outcome once known. It survives process death; the transfer itself is held by the
/// system's background session. A source inside the app's containers is stored relative to its
/// container, so it still points at the right file after an app update moves it.
struct StoredBackgroundUpload: Codable {
  static let currentVersion = 1

  var v = StoredBackgroundUpload.currentVersion
  let id: String
  let url: String
  let method: String
  let headers: [String: String]
  /// The source when it lies in one of the app's containers.
  let source: FileSystemSandboxLocation?
  /// The source's absolute path, for a source outside the app's containers.
  let sourcePath: String
  /// The source's name: the file part's filename in a multipart form.
  let fileName: String
  /// The file's content type: the whole body's, or the file part's in a multipart form.
  let fileContentType: String
  /// Present for a multipart body; absent for the file's bytes alone.
  let form: BackgroundUploadForm?
  /// The file name of this upload's snapshot, unique to this start: a later start under the same
  /// id never shares a file or a session task with it, and a snapshot no record names is an orphan.
  let snapshotName: String
  let allowMetered: Bool
  private var stateName = BackgroundUploadState.active.stringValue
  /// The snapshot's length once it is complete; nil while it is still to be written.
  var snapshotSize: Int64?
  /// The request's `Content-Type` once the snapshot is complete, a multipart form's with its boundary.
  var bodyContentType: String?
  /// The most body bytes a failed attempt sent: another attempt follows only one that sent more.
  var mostSent: Int64 = 0
  /// The reply's status once the state is completed.
  var status: Int?
  /// The reply's headers once the state is completed, with lowercase names.
  var responseHeaders: [String: String]?
  /// The `FileSystemErrorCode` spelling once the state is failed.
  var errorCode: String?
  var errorMessage: String?

  private enum CodingKeys: String, CodingKey {
    case v, id, url, method, headers, source, sourcePath, fileName, fileContentType, form, snapshotName, allowMetered
    case snapshotSize, bodyContentType, mostSent, status, responseHeaders, errorCode, errorMessage
    case stateName = "state"
  }

  /// Validates a start's inputs and builds its record.
  /// - Throws: `invalidArgument` for an empty id or a URL that is not `http` or `https`.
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

  /// The record JS lists.
  var record: BackgroundUploadRecord { BackgroundUploadRecord(id: id, url: url, state: state) }

  /// The reply a completed upload resolves with.
  var result: BackgroundUploadResult {
    BackgroundUploadResult(status: Double(status ?? 0), headers: responseHeaders ?? [:])
  }

  /// The error a failed upload rejects with.
  var storedError: FileSystemError {
    FileSystemError(
      FileSystemErrorCode(rawValue: errorCode ?? "") ?? .unknown, errorMessage ?? "The background upload failed")
  }

  /// The request that sends the snapshot: the caller's method and headers, the body's content
  /// type as `upload` sets it, and no metered network unless allowed.
  func makeRequest() throws -> URLRequest {
    var request = try URLRequest.fileSystemTransfer(url, headers: headers)
    request.httpMethod = method
    if let bodyContentType { request.setValue(bodyContentType, forHTTPHeaderField: "Content-Type") }
    request.allowsCellularAccess = allowMetered
    request.allowsExpensiveNetworkAccess = allowMetered
    return request
  }

  /// The file the snapshot is made from, where the app's container is now.
  func sourceSnapshot() throws -> FileSystemAccessSnapshot {
    FileSystemAccessSnapshot(try source?.resolve(isDirectory: false) ?? URL(fileURLWithPath: sourcePath))
  }
}
