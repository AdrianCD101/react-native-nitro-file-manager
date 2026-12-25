import Foundation
import ImageIO

extension FileSystemFileIO {
  /// Returns `nil` for a file ImageIO cannot read as an image; a missing file still throws `notFound`.
  static func imageProperties(_ url: URL) throws -> [CFString: Any]? {
    // Opening the file first gives a missing file or a directory the library's own error codes.
    try withFile(url) { _ in
      let options = [kCGImageSourceShouldCache: false] as CFDictionary
      guard let source = CGImageSourceCreateWithURL(url as CFURL, options) else { return nil }
      return CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    }
  }
}
