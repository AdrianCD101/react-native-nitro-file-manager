import Foundation
import UniformTypeIdentifiers

/// Loads one photo picker item into the import's staging. Apple deletes the loaded file when its
/// handler returns, so the copy happens inside the handler (ADR-0043).
enum PickedMediaItem {
  /// Runs on the request's worker and blocks it until the item is staged.
  static func load(_ provider: NSItemProvider, as type: UTType, operation: HybridPickerOperation,
    transaction: PickerImportTransaction) throws -> PickerPreparedEntry {
    try operation.requireRunning()
    let load = MediaItemLoad()
    let progress = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
      load.finish {
        guard let url else {
          throw FileSystemError(.ioError, error?.localizedDescription ?? "The photo picker item could not be loaded")
        }
        let snapshot = try transaction.copy(url, named: fileName(of: provider, loadedAt: url, type: type),
          operation: operation)
        return PickerPreparedEntry(snapshot: snapshot, importedType: FileSystemImportedType(mimeType: type.preferredMIMEType))
      }
    }
    let stopWatching = operation.onCancellation {
      if load.abandon() { progress.cancel() }
    }
    defer { stopWatching() }
    return try load.wait()
  }

  /// The item's own name with the loaded file's extension, such as `IMG_0042.HEIC`. A name the
  /// file system cannot take falls back to `media` with that extension.
  private static func fileName(of provider: NSItemProvider, loadedAt url: URL, type: UTType) -> String {
    let base = provider.suggestedName ?? url.deletingPathExtension().lastPathComponent
    let pathExtension = url.pathExtension.isEmpty ? (type.preferredFilenameExtension ?? "") : url.pathExtension
    let suffix = pathExtension.isEmpty || base.hasSuffix(".\(pathExtension)") ? "" : ".\(pathExtension)"
    let name = base + suffix
    let unsafe = name.contains("\\") || name.unicodeScalars.contains { CharacterSet.controlCharacters.contains($0) }
    if !unsafe, (try? FileSystemEntryName.validate(name)) != nil { return name }
    return pathExtension.isEmpty ? "media" : "media.\(pathExtension)"
  }
}
