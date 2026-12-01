import Foundation
import UniformTypeIdentifiers

enum PickedDocument {
  /// Runs only on the request's worker. The actual scoped URL stays alive through
  /// coordination, verification, copying and construction of the returned object.
  static func prepare(_ url: URL, configuration: PickerConfiguration, operation: HybridPickerOperation,
    transaction: PickerImportTransaction?) throws -> PickerPreparedEntry {
    try operation.requireRunning()
    guard url.isFileURL else { throw FileSystemError(.unsupportedScheme, "The picker did not return a file URL") }
    let lease = FileSystemScopedRoots.shared.acquire(url, isDirectory: configuration.isDirectory)
    let source = FileSystemAccessSnapshot(url, lease: lease)
    return try PickerCoordinatedRead.perform(source, operation: operation) { readable in
      try operation.requireRunning()
      try FileSystemEntryAccess.verify(readable, isDirectory: configuration.isDirectory)
      let values = try readable.resourceValues(forKeys: [.nameKey, .contentTypeKey])
      guard let name = values.name else { throw FileSystemError(.invalidArgument, "The provider did not supply a filename") }
      try FileSystemEntryName.validate(name)
      guard !name.contains("\\"), !name.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
        throw FileSystemError(.invalidArgument, "The provider supplied an unsafe filename")
      }
      if !configuration.isDirectory { try PickerMimeType.requireMatch(values.contentType, filters: configuration.filters) }
      try operation.requireRunning()
      let mimeType = configuration.isDirectory ? nil : values.contentType?.preferredMIMEType
      if let transaction {
        return PickerPreparedEntry(snapshot: try transaction.copy(readable, named: name, operation: operation),
          importedType: FileSystemImportedType(mimeType: mimeType))
      }
      // Preserve the original scoped root, even when coordination handed us a
      // temporary readable alias; open mode always returns the original location.
      let snapshot = FileSystemAccessSnapshot(URL(fileURLWithPath: url.path, isDirectory: configuration.isDirectory), lease: lease)
      return PickerPreparedEntry(snapshot: snapshot, importedType: nil)
    }
  }
}
