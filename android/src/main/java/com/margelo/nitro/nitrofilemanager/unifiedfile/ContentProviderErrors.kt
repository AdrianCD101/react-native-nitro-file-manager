package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.FileNotFoundException
import java.io.IOException

internal object ContentProviderErrors {
  inline fun <T> map(operation: String, call: () -> T): T = try {
    call()
  } catch (error: FileSystemException) {
    throw error
  } catch (error: FileNotFoundException) {
    throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "$operation: ${error.message ?: "no such document"}", error)
  } catch (error: SecurityException) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "$operation: ${error.message ?: "the provider refused"}", error)
  } catch (error: UnsupportedOperationException) {
    throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "$operation: ${error.message ?: "the provider does not support this"}", error)
  } catch (error: IllegalArgumentException) {
    throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "$operation: ${error.message ?: "the provider rejected the URI"}", error)
  } catch (error: IllegalStateException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: ${error.message ?: "the provider failed"}", error)
  } catch (error: IOException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: ${error.message ?: "I/O error"}", error)
  }

  /**
   * Some providers refuse an unsupported write mode with `FileNotFoundException`, as Drive does
   * for `wa`, so [exists] decides: a document still there was refused (`permissionDenied`).
   */
  inline fun <T> mapWriteOpen(operation: String, mode: String, exists: () -> Boolean, call: () -> T): T = try {
    map(operation, call)
  } catch (error: FileSystemException) {
    val cause = error.cause
    if (error.code != FileSystemErrorCode.NOT_FOUND || cause !is FileNotFoundException) throw error
    if (!runCatching { exists() }.getOrDefault(false)) throw error
    throw FileSystemException(
      FileSystemErrorCode.PERMISSION_DENIED,
      "$operation: the provider refused mode $mode on an existing document (${cause.message ?: "unsupported mode"})",
      cause,
    )
  }
}
