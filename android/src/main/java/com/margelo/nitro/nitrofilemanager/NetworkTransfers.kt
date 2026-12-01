package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * Starts one transfer on [NetworkHttpClient.scope]. The coroutine holds the transfer until it
 * settles, so dropping every JS reference does not stop it (ADR-0003).
 */
internal object NetworkTransfers {
  /** Claims the test holds now, on the calling thread, and keeps [retaining]'s picked access until the transfer settles. */
  fun <T> run(operation: HybridTransferOperation, retaining: UnifiedFile, work: (TransferHolds) -> T): Promise<T> {
    val holds = TransferHolds()
    val access: AutoCloseable = (retaining as? AccessLeasedFile)?.retainAccess() ?: AutoCloseable {}
    return Promise.async(NetworkHttpClient.scope) {
      try {
        operation.begin()
        work(holds)
      } catch (error: Throwable) {
        throw FileSystemException.convert(error)
      } finally {
        holds.close()
        access.close()
      }
    }
  }
}
