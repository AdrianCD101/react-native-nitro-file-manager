import Foundation
import Photos

extension FileSystemError {
  /// A Photos change error is `permissionDenied` once access no longer covers the save, else `ioError`.
  static func photosChange(_ error: Error, level: PHAccessLevel) -> Error {
    let native = error as NSError
    guard native.domain == PHPhotosErrorDomain else { return error }
    let granted = GalleryAuthorization.isGranted(PHPhotoLibrary.authorizationStatus(for: level), level)
    return FileSystemError(granted ? .ioError : .permissionDenied, native.localizedDescription)
  }
}
