package com.margelo.nitro.nitrofilemanager

/**
 * Mirrors the TypeScript `FileSystemErrorCode` union, which generates no native enum. [rawValue]
 * is the exact JS spelling the `"<code>: <message>"` format and the `error.code` parser rely on.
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
