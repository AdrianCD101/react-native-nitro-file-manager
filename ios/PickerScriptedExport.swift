import Foundation

/// Test seam only. With no chooser to copy the offered file, the seam copies it into the scripted
/// destination; open and import choosers deliver the scripted URLs unchanged.
enum PickerScriptedExport {
  static func deliver(_ scripted: [URL], configuration: PickerConfiguration, operation: HybridPickerOperation,
    completion: @escaping @Sendable (Result<[URL], FileSystemError>) -> Void) {
    guard let source = configuration.exporting, let destination = scripted.first else {
      completion(.success(scripted))
      return
    }
    DispatchQueue.global(qos: .utility).async {
      do {
        try PickerCopyIO.copy(source, to: destination, operation: operation)
        completion(.success([destination]))
      } catch {
        completion(.failure(FileSystemError.convert(error)))
      }
    }
  }
}
