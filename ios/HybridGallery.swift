import NitroModules

final class HybridGallery: HybridGallerySpec {
  var supportsSave: Bool { true }

  /// Add-only access without `iosAlbum`; read/write with it. `androidAlbum` is Android-only.
  func save(file: EntryReference, options: GallerySaveRequest?) throws -> Promise<String> {
    GallerySave.start(try file.resolveFile(), album: options?.iosAlbum)
  }
}
