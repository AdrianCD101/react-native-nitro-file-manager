import Foundation
import Photos
import UniformTypeIdentifiers

/// Captured location/provenance; source access stays owned through the Photos transaction.
struct GallerySource: @unchecked Sendable {
  let access: FileSystemAccessSnapshot
  private let importedType: FileSystemImportedType?

  init(_ spec: any HybridFileSpec) throws {
    guard let file = spec as? HybridFile else {
      throw FileSystemError(.invalidArgument, "Expected a file created by this library")
    }
    let captured = file.location.fileSnapshot
    access = captured.access
    importedType = captured.imported
  }

  /// Called on the worker before the permission request. Never reads the whole file.
  func validate() throws -> PHAssetResourceType {
    do {
      try PickerCoordinatedRead.perform(access) { readable in
        try FileSystemFileIO.withFile(readable) { _ in }
      }
    } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .isADirectory {
        throw FileSystemError(.invalidArgument, "Gallery.save requires a file, not a directory")
      }
      throw failure
    }
    let mime: String?
    if let importedType {
      mime = importedType.mimeType
    } else {
      mime = UTType(filenameExtension: access.url.pathExtension)?.preferredMIMEType
    }
    guard let mime, mime.range(of: "\\A(image|video)/[a-zA-Z0-9!#$&^_.+\\-]+\\z", options: [.regularExpression, .caseInsensitive]) != nil else {
      throw FileSystemError(.invalidArgument, "Gallery.save requires an image or video MIME type")
    }
    return mime.lowercased().hasPrefix("image/") ? .photo : .video
  }
}
