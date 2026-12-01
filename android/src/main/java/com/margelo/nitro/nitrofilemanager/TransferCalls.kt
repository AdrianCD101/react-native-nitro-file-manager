package com.margelo.nitro.nitrofilemanager

import okhttp3.Request
import okhttp3.Response
import java.io.IOException

/** Runs HTTP calls for one transfer, stopped by its operation's cancel. */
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

  /** A failed network read or write is `cancelled` after a cancel won, and `networkError` otherwise. */
  fun networkFailure(error: IOException, operation: HybridTransferOperation): Nothing {
    operation.requireActive()
    throw FileSystemException(FileSystemErrorCode.NETWORK_ERROR, error.message ?: "The connection failed", error)
  }
}
