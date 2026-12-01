import Photos

extension GalleryReadAuthorization {
  /// The app's read/write Photos authorization, which the test hooks need and `Gallery.save` never asks for.
  static func current() -> GalleryReadAuthorization {
    switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
    case .authorized: return .authorized
    case .limited: return .limited
    case .denied: return .denied
    case .restricted: return .restricted
    case .notDetermined: return .notdetermined
    @unknown default: return .denied
    }
  }
}
