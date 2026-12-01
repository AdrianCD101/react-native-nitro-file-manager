package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob

/**
 * Owner of all asynchronous filesystem work. Bounded I/O parallelism keeps a
 * burst of whole-file reads from exhausting the shared IO pool, and the
 * supervisor keeps one failed operation from cancelling its siblings.
 *
 * Callers capture immutable inputs (the current backend, option values, copied
 * buffers) on the JS thread before calling [async]; nothing here reads mutable
 * HybridObject state.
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

  /**
   * [async] that retains [retaining]'s access lease, taken now on the calling thread,
   * until [operation] settles. The work then outlives its entry's `dispose()` (L2),
   * and its lease ends with the work rather than at garbage collection.
   */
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

  /** Run a bounded synchronous [operation] on the calling thread with the same error conversion. */
  inline fun <T> sync(operation: () -> T): T = try {
    operation()
  } catch (error: Throwable) {
    throw FileSystemException.convert(error)
  }
}
