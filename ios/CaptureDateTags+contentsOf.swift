import Foundation
import ImageIO

extension CaptureDateTags {
  /// A file ImageIO cannot read as an image records no tags; a missing file still throws `notFound`.
  init(contentsOf url: URL) throws {
    // Opening the file first gives a missing file or a directory the library's own error codes.
    let properties = try FileSystemFileIO.withFile(url) { _ -> [CFString: Any]? in
      let options = [kCGImageSourceShouldCache: false] as CFDictionary
      guard let source = CGImageSourceCreateWithURL(url as CFURL, options) else { return nil }
      return CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    }
    let exif = properties?[kCGImagePropertyExifDictionary] as? [CFString: Any]
    self.init(
      dateTimeOriginal: exif?[kCGImagePropertyExifDateTimeOriginal] as? String,
      offsetTimeOriginal: exif?[kCGImagePropertyExifOffsetTimeOriginal] as? String)
  }
}
