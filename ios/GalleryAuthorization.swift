import Foundation
import Photos

enum GalleryAuthorization {
  /// Check configuration before invoking Photos: a missing usage key otherwise terminates iOS apps.
  static func request(_ completion: @escaping @Sendable (Result<Void, FileSystemError>) -> Void) {
    guard let usage = Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryAddUsageDescription") as? String,
      !usage.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      completion(.failure(FileSystemError(.permissionDenied, "Gallery.save requires NSPhotoLibraryAddUsageDescription in the app's Info.plist")))
      return
    }
    let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
    if status == .notDetermined {
      PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
        completion(result(status))
      }
    } else {
      completion(result(status))
    }
  }

  private static func result(_ status: PHAuthorizationStatus) -> Result<Void, FileSystemError> {
    switch status {
    case .authorized: return .success(())
    default: return .failure(FileSystemError(.permissionDenied, "Photo library add-only access was not authorized"))
    }
  }
}
