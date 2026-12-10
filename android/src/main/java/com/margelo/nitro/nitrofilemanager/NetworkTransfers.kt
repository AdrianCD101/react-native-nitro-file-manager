package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** The coroutine holds the transfer, so dropping every JS reference does not stop it (ADR-0003). */
internal object NetworkTransfers {
  /** Claims the test holds and [retaining]'s access now, on the calling thread. */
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
