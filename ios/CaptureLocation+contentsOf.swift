import Foundation
import ImageIO

extension CaptureLocation {
  /// `nil` unless the file is an image that records both coordinates.
  init?(contentsOf url: URL) throws {
    let gps = try FileSystemFileIO.imageProperties(url)?[kCGImagePropertyGPSDictionary] as? [CFString: Any]
    guard
      let latitude = gps?[kCGImagePropertyGPSLatitude] as? Double,
      let latitudeRef = gps?[kCGImagePropertyGPSLatitudeRef] as? String,
      let longitude = gps?[kCGImagePropertyGPSLongitude] as? Double,
      let longitudeRef = gps?[kCGImagePropertyGPSLongitudeRef] as? String
    else { return nil }
    // ImageIO gives both coordinates unsigned, with the hemisphere beside them.
    self.init(
      latitude: latitudeRef == "S" ? -latitude : latitude,
      longitude: longitudeRef == "W" ? -longitude : longitude)
  }
}
