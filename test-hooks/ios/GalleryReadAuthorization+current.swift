import Photos

extension GalleryReadAuthorization {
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
