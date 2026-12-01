import Foundation

extension FileSystemError {
  /// A URLSession failure: `networkError` for the connection, otherwise the filesystem's reading.
  static func urlSessionFailure(_ error: Error) -> FileSystemError {
    let native = error as NSError
    guard native.domain == NSURLErrorDomain else { return convert(error) }
    return FileSystemError(.networkError, native.localizedDescription)
  }
}
