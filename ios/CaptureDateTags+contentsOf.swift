import Foundation
import ImageIO

extension CaptureDateTags {
  /// A file that is not an image records no tags.
  init(contentsOf url: URL) throws {
    let exif = try FileSystemFileIO.imageProperties(url)?[kCGImagePropertyExifDictionary] as? [CFString: Any]
    self.init(
      dateTimeOriginal: exif?[kCGImagePropertyExifDateTimeOriginal] as? String,
      offsetTimeOriginal: exif?[kCGImagePropertyExifOffsetTimeOriginal] as? String)
  }
}
