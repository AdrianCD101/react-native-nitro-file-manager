import Foundation

/// What the library keeps on disk for one background download until its outcome reaches JS: the
/// request, the destination and the outcome once known. It survives process death; the transfer
/// itself is held by the system's background session. Locations are stored relative to the
/// app's container, so they still point at the right file after an app update moves it.
struct StoredBackgroundDownload: Codable {
  static let currentVersion = 1

  var v = StoredBackgroundDownload.currentVersion
  let id: String
  let url: String
  let headers: [String: String]
  let destination: FileSystemSandboxLocation
  let destinationIsDirectory: Bool
  let overwrite: Bool
  let allowMetered: Bool
  /// Unique to this start: its session tasks carry it beside the id, so a task of an earlier start
  /// under the same id never passes for this one's.
  let start: String
  private var stateName = BackgroundDownloadState.active.stringValue
  /// The downloaded file once the state is completed.
  var result: FileSystemSandboxLocation?
  /// The `FileSystemErrorCode` spelling once the state is failed.
  var errorCode: String?
  var errorMessage: String?
  /// The HTTP status of a failed `httpError`.
  var httpStatus: Int?

  private enum CodingKeys: String, CodingKey {
    case v, id, url, headers, destination, destinationIsDirectory, overwrite, allowMetered, start, result
    case errorCode, errorMessage, httpStatus
    case stateName = "state"
  }

  /// Validates a start's inputs and builds its record.
  /// - Throws: `invalidArgument` for an empty id, a URL that is not `http` or `https`, and a
  ///   destination that is not a sandbox entry.
  init(url: String, destination: EntryReference, request: BackgroundDownloadRequest) throws {
    guard !request.id.isEmpty else {
      throw FileSystemError(.invalidArgument, "A background download needs a non-empty id")
    }
    guard let target = FileSystemRelocation.target(of: try destination.resolve()) else {
      throw FileSystemError(.invalidArgument, "Destination must be a File or Directory from this library")
    }
    // A bundle is read-only, and a picked folder would need saved access of the library's own.
    guard let location = try FileSystemSandboxLocation.capture(target.url), location.container != "bundle" else {
      throw FileSystemError(.invalidArgument, "A background download's destination must be inside the app's own storage")
    }
    id = request.id
    self.url = url
    headers = request.headers ?? [:]
    self.destination = location
    destinationIsDirectory = target.isDirectory
    overwrite = request.overwrite ?? false
    allowMetered = request.allowMetered ?? true
    start = UUID().uuidString
    // Builds the request once, so a bad URL rejects now and never while the app is not running.
    _ = try makeRequest()
  }

  var state: BackgroundDownloadState {
    get { BackgroundDownloadState(fromString: stateName) ?? .failed }
    set { stateName = newValue.stringValue }
  }

  /// The record JS lists.
  var record: BackgroundDownloadRecord { BackgroundDownloadRecord(id: id, url: url, state: state) }

  /// The error a failed download rejects with.
  var storedError: FileSystemError {
    FileSystemError(
      FileSystemErrorCode(rawValue: errorCode ?? "") ?? .unknown, errorMessage ?? "The background download failed")
  }

  func makeRequest() throws -> URLRequest {
    try URLRequest.fileSystemBackgroundDownload(url, headers: headers, allowMetered: allowMetered)
  }

  /// The destination the caller gave, where the app's container is now.
  func destinationSnapshot() throws -> FileSystemAccessSnapshot {
    FileSystemAccessSnapshot(try destination.resolve(isDirectory: destinationIsDirectory))
  }

  /// The downloaded file of a completed download, where the app's container is now.
  func resultSnapshot() throws -> FileSystemAccessSnapshot {
    guard let result else { throw FileSystemError(.unknown, "The background download finished without a file") }
    return FileSystemAccessSnapshot(try result.resolve(isDirectory: false))
  }
}
