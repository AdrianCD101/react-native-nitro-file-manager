import PhotosUI
import UniformTypeIdentifiers

/// What the photo picker offers and how many items it hands over (ADR-0043).
struct MediaPickerConfiguration: Sendable {
  let includesImages: Bool
  let includesVideos: Bool
  /// The most items the user may choose; 0 means the system's maximum.
  let selectionLimit: Int

  init(request: NitroFileManagerPickMediaRequest?, multiple: Bool) throws {
    let kinds = request?.kinds ?? []
    // An empty list means both kinds, as an empty MIME filter means none for document picks.
    includesImages = kinds.isEmpty || kinds.contains(.image)
    includesVideos = kinds.isEmpty || kinds.contains(.video)
    guard multiple else {
      selectionLimit = 1
      return
    }
    guard let limit = request?.limit else {
      selectionLimit = 0
      return
    }
    guard limit.isFinite, limit >= 1, limit == limit.rounded(.down) else {
      throw FileSystemError(.invalidArgument, "limit must be a whole number of 1 or more")
    }
    // A limit beyond what an Int holds is no limit at all.
    selectionLimit = limit < Double(Int.max) ? Int(limit) : 0
  }

  /// The most items an import accepts from one selection.
  var maximumCount: Int { selectionLimit == 0 ? Int.max : selectionLimit }

  /// No photo library access is requested, and items load in their current representation, so
  /// HEIC and HEVC arrive unconverted.
  func makePickerConfiguration() -> PHPickerConfiguration {
    var configuration = PHPickerConfiguration()
    configuration.filter = filter
    configuration.selectionLimit = selectionLimit
    configuration.preferredAssetRepresentationMode = .current
    return configuration
  }

  /// The type an import loads for `provider`: a still image (a Live Photo's still, never its
  /// bundle) when images are offered, else a movie when videos are. Anything else rejects
  /// `invalidArgument`, as a document pick's mismatching type does.
  func contentType(of provider: NSItemProvider) throws -> UTType {
    let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
    if includesImages, let image = types.first(where: { $0.conforms(to: .image) && !$0.conforms(to: .livePhoto) }) {
      return image
    }
    if includesVideos, let movie = types.first(where: { $0.conforms(to: .movie) }) {
      return movie
    }
    throw FileSystemError(.invalidArgument, "The photo picker returned an item of a kind that was not requested")
  }

  private var filter: PHPickerFilter {
    switch (includesImages, includesVideos) {
    case (true, false): return .images
    case (false, true): return .videos
    default: return .any(of: [.images, .videos])
    }
  }
}
