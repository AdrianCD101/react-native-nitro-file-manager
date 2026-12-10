import Foundation
import Photos

enum GalleryAuthorization {
  /// Check configuration before invoking Photos: a missing usage key otherwise terminates iOS apps.
  static func request(_ level: PHAccessLevel, _ completion: @escaping @Sendable (Result<Void, FileSystemError>) -> Void) {
    let key = level == .readWrite ? "NSPhotoLibraryUsageDescription" : "NSPhotoLibraryAddUsageDescription"
    guard let usage = Bundle.main.object(forInfoDictionaryKey: key) as? String,
      !usage.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      completion(.failure(FileSystemError(.permissionDenied, "Gallery.save requires \(key) in the app's Info.plist")))
      return
    }
    let status = PHPhotoLibrary.authorizationStatus(for: level)
    if status == .notDetermined {
      PHPhotoLibrary.requestAuthorization(for: level) { status in
        completion(result(status, level))
      }
    } else {
      completion(result(status, level))
    }
  }

  /// Limited still lets the app create, find and fill its own albums (ADR-0044).
  static func isGranted(_ status: PHAuthorizationStatus, _ level: PHAccessLevel) -> Bool {
    status == .authorized || (status == .limited && level == .readWrite)
  }

  private static func result(_ status: PHAuthorizationStatus, _ level: PHAccessLevel) -> Result<Void, FileSystemError> {
    if isGranted(status, level) { return .success(()) }
    let access = level == .readWrite ? "read/write" : "add-only"
    return .failure(FileSystemError(.permissionDenied, "Photo library \(access) access was not authorized"))
  }
}
