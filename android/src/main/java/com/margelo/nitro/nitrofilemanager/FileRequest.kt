package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Runs a result-building request and commits only after work has released its resources. */
internal object FileRequest {
  fun <T> run(
    operation: HybridRequestOperationSpec,
    retaining: UnifiedFile,
    onProgress: ((ByteProgress) -> Unit)? = null,
    onFailure: (Throwable) -> Throwable = { it },
    work: suspend (RequestSteps) -> T,
  ): Promise<T> {
    val request = operation as? HybridRequestOperation
      ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Invalid request operation")
    return FileSystemDispatcher.async(retaining = retaining) {
      request.begin()
      try {
        RequestSteps(request, onProgress?.let(::ByteProgressReporter)).use { steps ->
          val result = work(steps)
          // A request with no chunks must still park its claimed hold before committing.
          steps.complete()
          return@async result
        }
      } catch (error: Throwable) {
        val failure = try {
          request.requireActive()
          error
        } catch (cancelled: Throwable) {
          cancelled
        }
        throw onFailure(failure)
      }
    }
  }
}
