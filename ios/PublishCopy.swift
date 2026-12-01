import Foundation

/// Stages a complete copy outside Documents before publishing its final name.
enum PublishCopy {
  /// Copies and closes the source before exclusively moving the result into Documents.
  /// Failures remove the owned copy while preserving the original error code.
  static func copy(_ source: FileSystemAccessSnapshot, options: PublishRequest?, operation: HybridPublishOperation) throws -> any HybridFileSpec {
    try operation.requireActive()
    try PublishHost.requireVisibleDocuments()
    let name = options?.name ?? source.url.lastPathComponent
    try PublishName.validate(name: name)
    if let folder = options?.folder { try PublishName.validate(folder: folder) }
    var staged: PublishStagedFile?
    do {
      try PickerCoordinatedRead.perform(source) { readable in
        try FileSystemFileIO.withFile(readable) { input in
          let file = try PublishStagedFile()
          staged = file
          try file.copyContents(from: input, operation: operation)
        }
      }
      guard let staged else { throw FileSystemError(.ioError, "No publish copy was staged") }
      let result = try PublishDirectory.withDirectory(folder: options?.folder) { directory, parent in
        try operation.requireActive()
        let chosen = try staged.move(into: parent, named: name, operation: operation)
        return HybridFile(url: directory.appendingPathComponent(chosen))
      }
      try operation.commit()
      return result
    } catch {
      throw staged?.removingCopy(after: error) ?? error
    }
  }
}
