import Foundation
import Photos

/// Always called on a worker queue.
enum GalleryAlbumInspector {
  static func inspect(_ identifier: String, title: String) throws -> GalleryAlbumInspection {
    try GalleryReadAuthorization.require()
    let albums = fetch(titled: title)
    guard let first = albums.firstObject else {
      return GalleryAlbumInspection(albumsWithTitle: 0, assetInFirstAlbum: false)
    }
    let options = PHFetchOptions()
    options.predicate = NSPredicate(format: "localIdentifier == %@", identifier)
    let held = PHAsset.fetchAssets(in: first, options: options).count > 0
    return GalleryAlbumInspection(albumsWithTitle: Double(albums.count), assetInFirstAlbum: held)
  }

  /// Blocks the worker until the user answers Photos' delete confirmation.
  static func delete(titled title: String) throws -> Int {
    try GalleryReadAuthorization.require()
    let albums = fetch(titled: title)
    guard albums.count > 0 else { return 0 }
    do {
      try PHPhotoLibrary.shared().performChangesAndWait { PHAssetCollectionChangeRequest.deleteAssetCollections(albums) }
    } catch {
      throw FileSystemError.photosDelete(error)
    }
    return albums.count
  }

  private static func fetch(titled title: String) -> PHFetchResult<PHAssetCollection> {
    let options = PHFetchOptions()
    options.predicate = NSPredicate(format: "title == %@", title)
    return PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: options)
  }
}
