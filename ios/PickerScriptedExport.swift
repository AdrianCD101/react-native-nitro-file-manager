import Foundation

/// Test seam only. A real export chooser copies the offered file in UIKit's own
/// process; a scripted selection has no chooser, so the seam performs that copy
/// itself into the scripted destination before delivering it. Open/import
/// choosers deliver the scripted URLs unchanged.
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
