import Photos

/// Finds or creates a user album by exact title, with no stored album ID (ADR-0044).
enum GalleryAlbum {
  /// The first user album titled exactly `title`, in Photos' own album order.
  static func find(titled title: String) -> PHAssetCollection? {
    let options = PHFetchOptions()
    options.predicate = NSPredicate(format: "title == %@", title)
    return PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: options).firstObject
  }

  /// Call inside `performChanges`, in the change that creates `asset`; without a title it adds nothing.
  static func add(_ asset: PHObjectPlaceholder?, to album: PHAssetCollection?, titled title: String?) {
    guard let asset, let title else { return }
    let request = album.flatMap { PHAssetCollectionChangeRequest(for: $0) }
      ?? PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: title)
    request.addAssets([asset] as NSArray)
  }
}
