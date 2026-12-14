import Foundation
import ImageIO

extension CaptureDateTags {
  /// A file ImageIO cannot read as an image records no tags; a missing file still throws `notFound`.
  init(contentsOf url: URL) throws {
    let properties = try FileSystemFileIO.withFile(url) { _ in
      CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary)
        .flatMap { CGImageSourceCopyPropertiesAtIndex($0, 0, nil) as? [CFString: Any] }
    }
    let exif = properties?[kCGImagePropertyExifDictionary] as? [CFString: Any]
    self.init(
      dateTimeOriginal: exif?[kCGImagePropertyExifDateTimeOriginal] as? String,
      offsetTimeOriginal: exif?[kCGImagePropertyExifOffsetTimeOriginal] as? String)
  }
}
