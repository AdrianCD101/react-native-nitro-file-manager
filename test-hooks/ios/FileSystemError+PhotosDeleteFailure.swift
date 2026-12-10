import Foundation
import Photos

extension FileSystemError {
  /// A refused delete confirmation is `permissionDenied`; any other Photos failure `ioError`.
  static func photosDelete(_ error: Error) -> FileSystemError {
    let native = error as NSError
    let refused = native.domain == PHPhotosErrorDomain && native.code == PHPhotosError.userCancelled.rawValue
    return FileSystemError(refused ? .permissionDenied : .ioError, native.localizedDescription)
  }
}
