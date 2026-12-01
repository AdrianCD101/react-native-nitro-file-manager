import Foundation

/// The text a resumable download hands back when it keeps its partial file: the request, the
/// folder holding the destination and the partial file, and the validator of the reply the partial
/// file came from. JSON, then base64, so the app stores one string. Decoding rejects text the other
/// platform or another version made.
struct DownloadResumeData: Codable {
  static let currentVersion = 1
  static let currentPlatform = "ios"

  var v = DownloadResumeData.currentVersion
  var platform = DownloadResumeData.currentPlatform
  let url: String
  let headers: [String: String]
  /// The folder holding the destination and the partial file, as a `file://` URI.
  let folderURI: String
  /// The destination's name in the folder.
  let name: String
  /// The partial file's name in the folder.
  let partialName: String
  let overwrite: Bool
  /// The strong `ETag` or the `Last-Modified` of the reply the partial file holds; nil when it had neither.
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

  /// The folder as a URL, with the access a live picked folder still grants.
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
