import NitroModules

final class HybridGallery: HybridGallerySpec {
  var supportsSave: Bool { true }

  func save(file: EntryReference) throws -> Promise<String> {
    GallerySave.start(try file.resolveFile())
  }
}
