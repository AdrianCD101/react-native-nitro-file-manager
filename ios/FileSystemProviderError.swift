import FileProvider
import Foundation

enum FileSystemProviderError {
  static func convert(_ error: NSError) -> FileSystemError {
    if #available(iOS 16.0, *) {
      if error.code == NSFileProviderError.Code.directoryNotEmpty.rawValue {
        return FileSystemError(.directoryNotEmpty, error.localizedDescription)
      }
      if error.code == NSFileProviderError.Code.domainDisabled.rawValue {
        return FileSystemError(.permissionDenied, error.localizedDescription)
      }
    }
    let code: FileSystemErrorCode
    switch NSFileProviderError.Code(rawValue: error.code) {
    case .notAuthenticated: code = .permissionDenied
    case .noSuchItem: code = .notFound
    case .filenameCollision: code = .alreadyExists
    case .serverUnreachable: code = .ioError
    case .insufficientQuota: code = .ioError
    default:
      if let underlying = error.userInfo[NSUnderlyingErrorKey] as? Error { return FileSystemError.convert(underlying) }
      code = .ioError
    }
    return FileSystemError(code, error.localizedDescription)
  }
}
