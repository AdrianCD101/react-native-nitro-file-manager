package com.margelo.nitro.nitrofilemanager

/**
 * Native mirror of the TypeScript `FileSystemErrorCode` union. The union does not
 * generate a native enum, so [rawValue] carries the exact JS spelling that the
 * `"<code>: <message>"` error format and the Phase 3 `error.code` parser rely on.
 */
enum class FileSystemErrorCode(val rawValue: String) {
  NOT_FOUND("notFound"),
  ALREADY_EXISTS("alreadyExists"),
  PERMISSION_DENIED("permissionDenied"),
  NOT_A_DIRECTORY("notADirectory"),
  IS_A_DIRECTORY("isADirectory"),
  DIRECTORY_NOT_EMPTY("directoryNotEmpty"),
  INVALID_PATH("invalidPath"),
  INVALID_ARGUMENT("invalidArgument"),
  HANDLE_CLOSED("handleClosed"),
  UNSUPPORTED_SCHEME("unsupportedScheme"),
  IO_ERROR("ioError"),
  CANCELLED("cancelled"),
  NO_HANDLER("noHandler"),
  HTTP_ERROR("httpError"),
  NETWORK_ERROR("networkError"),
  UNSUPPORTED("unsupported"),
  BUSY("busy"),
  NOT_FOREGROUND("notForeground"),
  UNKNOWN("unknown");

  override fun toString(): String = rawValue
}
