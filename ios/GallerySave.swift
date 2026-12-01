import Foundation
import NitroModules
import Photos

enum GallerySave {
  private static let worker = DispatchQueue(label: "nitro.gallery.save", qos: .userInitiated)

  /// Manual Promise only at the permission-callback boundary; the transaction itself is worker-owned.
  static func start(_ file: any HybridFileSpec) -> Promise<String> {
    let source: GallerySource
    do { source = try GallerySource(file) }
    catch { return Promise.rejected(withError: FileSystemError.convert(error)) }
    let promise = Promise<String>()
    worker.async {
      do {
        let kind = try source.validate()
        GalleryAuthorization.request { result in
          switch result {
          case .failure(let error): promise.reject(withError: error)
          case .success:
            worker.async {
              do { promise.resolve(withResult: try save(source, kind: kind)) }
              catch { promise.reject(withError: FileSystemError.convert(error)) }
            }
          }
        }
      } catch { promise.reject(withError: FileSystemError.convert(error)) }
    }
    return promise
  }

  private static func save(_ source: GallerySource, kind: PHAssetResourceType) throws -> String {
    // Blocking here is deliberate: this is our worker, never the main thread.
    // The coordinated read and security scope enclose the ENTIRE Photos transaction,
    // not just the change-block submission. No semaphore or callback-held coordinator.
    return try PickerCoordinatedRead.perform(source.access) { readable in
      try FileSystemFileIO.withFile(readable) { _ in }
      var identifier: String?
      do {
        try PHPhotoLibrary.shared().performChangesAndWait {
          let request = PHAssetCreationRequest.forAsset()
          let options = PHAssetResourceCreationOptions()
          options.shouldMoveFile = false
          options.originalFilename = source.access.url.lastPathComponent
          request.addResource(with: kind, fileURL: readable, options: options)
          identifier = request.placeholderForCreatedAsset?.localIdentifier
        }
      } catch {
        let native = error as NSError
        if native.domain == PHPhotosErrorDomain {
          let denied = PHPhotoLibrary.authorizationStatus(for: .addOnly) != .authorized
          throw FileSystemError(denied ? .permissionDenied : .ioError, native.localizedDescription)
        }
        throw error
      }
      guard let identifier, !identifier.isEmpty else {
        throw FileSystemError(.ioError, "Photos completed without a saved asset identifier")
      }
      return identifier
    }
  }
}
