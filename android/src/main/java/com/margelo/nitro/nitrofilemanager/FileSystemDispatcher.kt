package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob

/**
 * Bounded parallelism keeps a burst of whole-file reads from exhausting the shared IO pool.
 * Callers capture inputs on the JS thread; nothing here reads mutable HybridObject state.
 */
object FileSystemDispatcher {
  @OptIn(ExperimentalCoroutinesApi::class)
  private val dispatcher = Dispatchers.IO.limitedParallelism(4)
  private val scope = CoroutineScope(SupervisorJob() + dispatcher)

  /** Run [operation] off the JS thread; every failure rejects as a [FileSystemException]. */
  fun <T> async(operation: suspend () -> T): Promise<T> = Promise.async(scope) {
    try {
      operation()
    } catch (error: Throwable) {
      throw FileSystemException.convert(error)
    }
  }

  /** The lease, taken now, lets the work outlive its entry's `dispose()` (L2). */
  fun <T> async(retaining: UnifiedFile, operation: suspend () -> T): Promise<T> {
    val access: AutoCloseable = (retaining as? AccessLeasedFile)?.retainAccess() ?: AutoCloseable {}
    try {
      return async {
        try { operation() } finally { access.close() }
      }
    } catch (error: Throwable) {
      access.close()
      throw error
    }
  }

  /** For bounded work only: it runs on the calling thread. */
  inline fun <T> sync(operation: () -> T): T = try {
    operation()
  } catch (error: Throwable) {
    throw FileSystemException.convert(error)
  }
}
