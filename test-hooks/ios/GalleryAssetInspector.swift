import Foundation
import Photos

/// Test-only PhotoKit readback for assets `Gallery.save` created. Always called on a worker queue.
enum GalleryAssetInspector {
  private static let absent = GalleryAssetInspection(
    found: false, mediaKind: .other, pixelWidth: 0, pixelHeight: 0, durationSeconds: 0, decodable: false,
    relativePath: nil
  )

  static func inspect(_ identifier: String, completion: @escaping @Sendable (Result<GalleryAssetInspection, Error>) -> Void) {
    do { try requireReadAuthorization() }
    catch { return completion(.failure(error)) }
    guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [identifier], options: nil).firstObject else {
      return completion(.success(absent))
    }
    let kind: GalleryMediaKind
    switch asset.mediaType {
    case .image: kind = .image
    case .video: kind = .video
    default: kind = .other
    }
    let report: @Sendable (Bool) -> Void = { decodable in
      completion(.success(GalleryAssetInspection(
        found: true, mediaKind: kind, pixelWidth: Double(asset.pixelWidth), pixelHeight: Double(asset.pixelHeight),
        durationSeconds: asset.duration, decodable: decodable, relativePath: nil
      )))
    }
    switch kind {
    case .video:
      let options = PHVideoRequestOptions()
      options.isNetworkAccessAllowed = false
      PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { avAsset, _, _ in
        guard let avAsset else { return report(false) }
        avAsset.loadValuesAsynchronously(forKeys: ["playable"]) { report(avAsset.isPlayable) }
      }
    case .image:
      let options = PHImageRequestOptions()
      options.isNetworkAccessAllowed = false
      options.deliveryMode = .highQualityFormat
      PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, _ in
        report(data.map { !$0.isEmpty } ?? false)
      }
    case .other:
      report(false)
    }
  }

  /// Blocks the worker until the user answers Photos' delete confirmation. Returns how many assets were held.
  static func delete(_ identifiers: [String]) throws -> Int {
    try requireReadAuthorization()
    guard !identifiers.isEmpty else { return 0 }
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: identifiers, options: nil)
    guard assets.count > 0 else { return 0 }
    do {
      try PHPhotoLibrary.shared().performChangesAndWait { PHAssetChangeRequest.deleteAssets(assets) }
    } catch {
      let native = error as NSError
      let refused = native.domain == PHPhotosErrorDomain && native.code == PHPhotosError.userCancelled.rawValue
      throw FileSystemError(refused ? .permissionDenied : .ioError, native.localizedDescription)
    }
    return assets.count
  }

  private static func requireReadAuthorization() throws {
    let status = GalleryReadAuthorization.current()
    guard status == .authorized || status == .limited else {
      throw FileSystemError(.permissionDenied, "GalleryTestHooks needs read/write Photos authorization (granted as test setup)")
    }
  }
}
