import NitroModules

final class HybridGallery: HybridGallerySpec {
  var supportsSave: Bool { true }

  /// Saves to Photos with add-only access. `options.androidAlbum` is Android-only: Photos albums
  /// would need full library access.
  func save(file: EntryReference, options: GallerySaveRequest?) throws -> Promise<String> {
    GallerySave.start(try file.resolveFile())
  }
}
