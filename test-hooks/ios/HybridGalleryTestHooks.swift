import Foundation
import NitroModules

/// Test-only root: read back and remove assets that `Gallery.save` stored in Photos.
final class HybridGalleryTestHooks: HybridGalleryTestHooksSpec {
  private static let queue = DispatchQueue(label: "nitro.gallery.test-hooks", qos: .userInitiated)

  var readAuthorization: GalleryReadAuthorization { GalleryReadAuthorization.current() }

  func inspectAsset(identifier: String) throws -> Promise<GalleryAssetInspection> {
    // Manual Promise: PHImageManager reports decodability through a completion handler.
    let promise = Promise<GalleryAssetInspection>()
    Self.queue.async {
      GalleryAssetInspector.inspect(identifier) { result in
        switch result {
        case .success(let inspection): promise.resolve(withResult: inspection)
        case .failure(let error): promise.reject(withError: error)
        }
      }
    }
    return promise
  }

  func deleteAssets(identifiers: [String]) throws -> Promise<Double> {
    Promise.parallel(Self.queue) { Double(try GalleryAssetInspector.delete(identifiers)) }
  }
}
