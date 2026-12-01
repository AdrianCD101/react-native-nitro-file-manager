enum FileSystemErrorCode: String {
  case notFound, alreadyExists, permissionDenied, notADirectory, isADirectory
  case directoryNotEmpty
  case invalidPath, invalidArgument, handleClosed, unsupportedScheme, ioError
  case cancelled, noHandler, httpError, networkError, unsupported, busy, notForeground, unknown
}
