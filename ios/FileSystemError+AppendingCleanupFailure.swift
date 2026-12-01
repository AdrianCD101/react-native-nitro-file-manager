import Foundation

extension FileSystemError {
  /// Keeps this error's code and message while recording that a follow-up
  /// cleanup step also failed, so neither failure is lost.
  func appendingCleanupFailure(_ error: Error, label: String) -> FileSystemError {
    FileSystemError(code, "\(message); \(label): \(FileSystemError.convert(error).description)")
  }
}
