package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InterruptedIOException
import java.nio.charset.CharacterCodingException

/**
 * The one exception that crosses into JS. Nitro rejects with fbjni's description, whose first
 * line is [toString], so JS sees `"<code>: <message>"` exactly as iOS emits it.
 */
class FileSystemException(
  val code: FileSystemErrorCode,
  val detail: String,
  cause: Throwable? = null,
) : Exception("$code: $detail", cause) {
  override fun toString(): String = message ?: "$code: $detail"

  companion object {
    /** Map a failed libc call to the errno-based code the iOS `posix` helper uses. */
    fun errno(operation: String, error: ErrnoException): FileSystemException {
      val code = when (error.errno) {
        OsConstants.ENOENT -> FileSystemErrorCode.NOT_FOUND
        OsConstants.EEXIST -> FileSystemErrorCode.ALREADY_EXISTS
        OsConstants.EACCES, OsConstants.EPERM, OsConstants.EROFS -> FileSystemErrorCode.PERMISSION_DENIED
        OsConstants.ENOTDIR -> FileSystemErrorCode.NOT_A_DIRECTORY
        OsConstants.EISDIR -> FileSystemErrorCode.IS_A_DIRECTORY
        OsConstants.ENOTEMPTY -> FileSystemErrorCode.DIRECTORY_NOT_EMPTY
        OsConstants.EINVAL, OsConstants.ENAMETOOLONG, OsConstants.ELOOP -> FileSystemErrorCode.INVALID_PATH
        else -> FileSystemErrorCode.IO_ERROR
      }
      return FileSystemException(code, "$operation: ${Os.strerror(error.errno)}", error)
    }

    /** No `java.nio.file` exceptions: they load only on API 26+, and no backend throws them. */
    fun convert(error: Throwable): FileSystemException = when (error) {
      is FileSystemException -> error
      is ErrnoException -> errno("Operation failed", error)
      is FileNotFoundException -> of(FileSystemErrorCode.NOT_FOUND, error)
      is SecurityException -> of(FileSystemErrorCode.PERMISSION_DENIED, error)
      is CharacterCodingException -> FileSystemException(FileSystemErrorCode.IO_ERROR, "Contents are not valid UTF-8", error)
      is InterruptedIOException, is IOException -> of(FileSystemErrorCode.IO_ERROR, error)
      else -> of(FileSystemErrorCode.UNKNOWN, error)
    }

    private fun of(code: FileSystemErrorCode, error: Throwable) =
      FileSystemException(code, error.message ?: error.javaClass.simpleName, error)
  }
}
