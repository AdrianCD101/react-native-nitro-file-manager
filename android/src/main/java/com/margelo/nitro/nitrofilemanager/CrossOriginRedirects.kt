package com.margelo.nitro.nitrofilemanager

import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response

/**
 * Stops a transfer at a redirect to another origin (ADR-0042): that 3xx reply is the transfer's
 * reply, so the caller's headers and an upload's body never reach a scheme, host or port the
 * caller did not name. OkHttp follows a redirect only when the reply has a `Location`, so on a
 * redirect to another origin the network interceptor moves that header aside, and the
 * application interceptor puts it back on the reply the transfer reads. Redirects within one
 * origin stay OkHttp's.
 */
internal object CrossOriginRedirects {
  /** Where a held `Location` waits; a server's own header of this name is dropped. */
  private const val HELD = "X-NFM-Held-Location"

  fun install(builder: OkHttpClient.Builder): OkHttpClient.Builder = builder
    .addNetworkInterceptor(Interceptor { hold(it.proceed(it.request())) })
    .addInterceptor(Interceptor { restore(it.proceed(it.request())) })

  private fun hold(response: Response): Response {
    val held = response.newBuilder().removeHeader(HELD)
    val location = response.header("Location")
    if (response.isRedirect && location != null && leavesOrigin(response.request.url, location)) {
      held.removeHeader("Location").header(HELD, location)
    }
    return held.build()
  }

  private fun restore(response: Response): Response {
    val location = response.header(HELD) ?: return response
    return response.newBuilder().removeHeader(HELD).header("Location", location).build()
  }

  /** A `Location` that does not resolve is not followed by OkHttp either, so it leaves nothing. */
  private fun leavesOrigin(from: HttpUrl, location: String): Boolean {
    val target = from.resolve(location) ?: return false
    return target.scheme != from.scheme || target.host != from.host || target.port != from.port
  }
}
