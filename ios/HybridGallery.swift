import NitroModules

final class HybridGallery: HybridGallerySpec {
  func save(file: EntryReference) throws -> Promise<String> {
    GallerySave.start(try file.resolveFile())
  }
}
