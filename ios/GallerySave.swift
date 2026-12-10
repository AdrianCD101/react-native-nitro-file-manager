import Foundation
import NitroModules
import Photos

enum GallerySave {
  private static let worker = DispatchQueue(label: "nitro.gallery.save", qos: .userInitiated)

  /// Manual Promise only at the permission-callback boundary; the transaction itself is worker-owned.
  static func start(_ file: any HybridFileSpec, album: String?) -> Promise<String> {
    let source: GallerySource
    do { source = try GallerySource(file) }
    catch { return Promise.rejected(withError: FileSystemError.convert(error)) }
    let level: PHAccessLevel = album == nil ? .addOnly : .readWrite
    let promise = Promise<String>()
    worker.async {
      do {
        let kind = try source.validate()
        GalleryAuthorization.request(level) { authorization in
          worker.async {
            settle(promise, after: authorization) { try save(source, kind: kind, album: album, level: level) }
          }
        }
      } catch { promise.reject(withError: FileSystemError.convert(error)) }
    }
    return promise
  }

  private static func settle(
    _ promise: Promise<String>, after authorization: Result<Void, FileSystemError>, _ work: () throws -> String
  ) {
    do {
      try authorization.get()
      promise.resolve(withResult: try work())
    } catch { promise.reject(withError: FileSystemError.convert(error)) }
  }

  private static func save(
    _ source: GallerySource, kind: PHAssetResourceType, album: String?, level: PHAccessLevel
  ) throws -> String {
    // Blocking is deliberate on our worker: the coordinated read and scope enclose the whole
    // Photos transaction, not just the change-block submission.
    return try PickerCoordinatedRead.perform(source.access) { readable in
      try FileSystemFileIO.withFile(readable) { _ in }
      var identifier: String?
      let existing = album.flatMap(GalleryAlbum.find(titled:))
      do {
        try PHPhotoLibrary.shared().performChangesAndWait {
          let request = PHAssetCreationRequest.forAsset()
          let options = PHAssetResourceCreationOptions()
          options.shouldMoveFile = false
          options.originalFilename = source.access.url.lastPathComponent
          request.addResource(with: kind, fileURL: readable, options: options)
          identifier = request.placeholderForCreatedAsset?.localIdentifier
          GalleryAlbum.add(request.placeholderForCreatedAsset, to: existing, titled: album)
        }
      } catch {
        throw FileSystemError.photosChange(error, level: level)
      }
      guard let identifier, !identifier.isEmpty else {
        throw FileSystemError(.ioError, "Photos completed without a saved asset identifier")
      }
      return identifier
    }
  }
}
