package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.FileNotFoundException
import java.io.IOException

/** Maps the ways a `ContentProvider` or `ContentResolver` refuses onto the shared error codes. */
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
   * [map] for opening a document in a write [mode] (`w`, `wt`, `wa`, `rw`). Some providers
   * refuse a mode they do not support with `FileNotFoundException`, the type they also use
   * for a missing document: Google Drive throws `FileNotFoundException("Unsupported mode: wa")`
   * for a document that exists and stays readable. The exception cannot tell the two
   * apart, and its message is provider-specific, so [exists] asks the provider instead: a
   * document that is still there was refused (`permissionDenied`, the provider-refusal code);
   * one that is gone, or that the provider will not confirm, stays `notFound`.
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
