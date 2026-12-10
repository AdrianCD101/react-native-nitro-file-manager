package com.margelo.nitro.nitrofilemanager

import okhttp3.Request
import okhttp3.Response
import java.io.IOException

internal object TransferCalls {
  fun execute(request: Request, operation: HybridTransferOperation): Response {
    val call = NetworkHttpClient.client.newCall(request)
    operation.onCancel { call.cancel() }
    try {
      return call.execute()
    } catch (error: IOException) {
      networkFailure(error, operation)
    }
  }

  /** `cancelled` after a cancel won, else `networkError`. */
  fun networkFailure(error: IOException, operation: HybridTransferOperation): Nothing {
    operation.requireActive()
    throw FileSystemException(FileSystemErrorCode.NETWORK_ERROR, error.message ?: "The connection failed", error)
  }
}
