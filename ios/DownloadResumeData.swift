import Foundation

/// JSON, then base64, so the app stores one string. Decoding rejects text the other platform or
/// another version made.
struct DownloadResumeData: Codable {
  static let currentVersion = 1
  static let currentPlatform = "ios"

  var v = DownloadResumeData.currentVersion
  var platform = DownloadResumeData.currentPlatform
  let url: String
  let headers: [String: String]
  /// A `file://` URI.
  let folderURI: String
  let name: String
  let partialName: String
  let overwrite: Bool
  /// The strong `ETag` or `Last-Modified` of the partial file's reply.
  let validator: String?

  private enum CodingKeys: String, CodingKey {
    case v, platform, url, headers, name, overwrite, validator
    case folderURI = "folder"
    case partialName = "partial"
  }

  func encoded() throws -> String {
    do {
      return try JSONEncoder().encode(self).base64EncodedString()
    } catch {
      throw FileSystemError(.unknown, "Cannot encode resume data")
    }
  }

  /// With the access a live picked folder still grants.
  func folderSnapshot() throws -> FileSystemAccessSnapshot {
    guard let url = URL(string: folderURI), url.isFileURL else { throw Self.unrecognized }
    return FileSystemAccessSnapshot(url)
  }

  static func decode(_ text: String) throws -> DownloadResumeData {
    guard let json = Data(base64Encoded: text),
      let value = try? JSONDecoder().decode(DownloadResumeData.self, from: json) else {
      throw unrecognized
    }
    guard value.platform == currentPlatform, value.v == currentVersion else {
      throw FileSystemError(.invalidArgument, "Resume data was made by another platform or version")
    }
    // The names are joined to the folder, so they must stay one path component inside it.
    guard (try? FileSystemEntryName.validate(value.name)) != nil,
      (try? FileSystemEntryName.validate(value.partialName)) != nil,
      value.partialName.hasPrefix(DownloadPartialFile.partialPrefix) else {
      throw unrecognized
    }
    return value
  }

  private static var unrecognized: FileSystemError { FileSystemError(.invalidArgument, "Unrecognized resume data") }
}
