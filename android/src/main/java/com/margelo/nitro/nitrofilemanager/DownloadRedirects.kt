package com.margelo.nitro.nitrofilemanager

import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.Request
import okhttp3.Response

/**
 * Goes on from where [CrossOriginRedirects] stops: another origin gets a new request with only the
 * library's own headers, so the caller's never leave the first (ADR-0042).
 */
internal object DownloadRedirects {
  /** OkHttp's own limit, which starts again with each new request. */
  private const val MAX_ORIGIN_CHANGES = 20

  fun execute(request: Request, ownHeaders: Headers, operation: HybridTransferOperation): Response {
    var response = TransferCalls.execute(request, operation)
    var changes = 0
    while (true) {
      val target = otherOrigin(response) ?: return response
      response.close()
      if (changes == MAX_ORIGIN_CHANGES) throw FileSystemException(FileSystemErrorCode.NETWORK_ERROR, "Too many redirects")
      changes += 1
      response = TransferCalls.execute(Request.Builder().url(target).headers(ownHeaders).build(), operation)
    }
  }

  /** Null for a final reply, and for a redirect from `https` to `http`. */
  private fun otherOrigin(response: Response): HttpUrl? {
    if (!response.isRedirect) return null
    val from = response.request.url
    val target = response.header("Location")?.let(from::resolve) ?: return null
    return if (from.isHttps && !target.isHttps) null else target
  }
}
