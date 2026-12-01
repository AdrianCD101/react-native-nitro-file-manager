import Foundation
import Darwin
import FileProvider

struct FileSystemError: Error, CustomStringConvertible {
  let code: FileSystemErrorCode
  let message: String

  init(_ code: FileSystemErrorCode, _ message: String) {
    self.code = code
    self.message = message
  }

  var description: String { "\(code.rawValue): \(message)" }

  static func posix(_ operation: String, errno value: Int32 = errno) -> FileSystemError {
    let code: FileSystemErrorCode
    switch value {
    case ENOENT: code = .notFound
    case EEXIST: code = .alreadyExists
    case EACCES, EPERM, EROFS: code = .permissionDenied
    case ENOTDIR: code = .notADirectory
    case EISDIR: code = .isADirectory
    case ENOTEMPTY: code = .directoryNotEmpty
    case EINVAL, ENAMETOOLONG, ELOOP: code = .invalidPath
    default: code = .ioError
    }
    return FileSystemError(code, "\(operation): \(String(cString: strerror(value)))")
  }

  static func convert(_ error: Error) -> FileSystemError {
    if let error = error as? FileSystemError { return error }
    let native = error as NSError
    if native.domain == NSPOSIXErrorDomain {
      return posix(native.localizedDescription, errno: Int32(native.code))
    }
    if native.domain == NSFileProviderErrorDomain {
      return FileSystemProviderError.convert(native)
    }
    if native.domain == NSCocoaErrorDomain {
      let code: FileSystemErrorCode
      switch native.code {
      case NSFileNoSuchFileError, NSFileReadNoSuchFileError: code = .notFound
      case NSFileWriteFileExistsError: code = .alreadyExists
      case NSFileReadNoPermissionError, NSFileWriteNoPermissionError,
        NSFileWriteVolumeReadOnlyError: code = .permissionDenied
      case NSFileReadInvalidFileNameError, NSFileWriteInvalidFileNameError: code = .invalidPath
      default:
        if let underlying = native.userInfo[NSUnderlyingErrorKey] as? Error {
          return convert(underlying)
        }
        code = .ioError
      }
      return FileSystemError(code, native.localizedDescription)
    }
    if let underlying = native.userInfo[NSUnderlyingErrorKey] as? Error { return convert(underlying) }
    return FileSystemError(.unknown, native.localizedDescription)
  }
}
