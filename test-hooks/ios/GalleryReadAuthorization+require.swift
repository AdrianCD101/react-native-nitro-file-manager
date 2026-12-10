import Foundation

extension GalleryReadAuthorization {
  static func require() throws {
    let status = current()
    guard status == .authorized || status == .limited else {
      throw FileSystemError(.permissionDenied, "GalleryTestHooks needs read/write Photos authorization (granted as test setup)")
    }
  }
}
