package com.margelo.nitro.nitrofilemanager

import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response

/**
 * A cross-origin redirect is the reply, so headers and bodies never leave the origin (ADR-0042).
 * An upload returns that reply; a download goes on in [DownloadRedirects].
 * The network interceptor hides `Location` so OkHttp stops; the app interceptor restores it.
 */
internal object CrossOriginRedirects {
  /** Where a held `Location` waits; a server's own header of this name is dropped. */
  private const val HELD = "X-NFM-Held-Location"

  fun install(builder: OkHttpClient.Builder): OkHttpClient.Builder = builder
    .addNetworkInterceptor(Interceptor { hold(it.proceed(it.request())) })
    .addInterceptor(Interceptor { restore(it.proceed(it.request())) })

  // OkHttp reads a header value that is not ASCII, but `header()` throws when given one.
  private fun hold(response: Response): Response {
    val headers = response.headers.newBuilder().removeAll(HELD)
    val location = response.header("Location")
    if (response.isRedirect && location != null && leavesOrigin(response.request.url, location)) {
      headers.removeAll("Location").addUnsafeNonAscii(HELD, location)
    }
    return response.newBuilder().headers(headers.build()).build()
  }

  private fun restore(response: Response): Response {
    val location = response.header(HELD) ?: return response
    val headers = response.headers.newBuilder().removeAll(HELD).addUnsafeNonAscii("Location", location)
    return response.newBuilder().headers(headers.build()).build()
  }

  /** A `Location` that does not resolve is not followed by OkHttp either, so it leaves nothing. */
  private fun leavesOrigin(from: HttpUrl, location: String): Boolean {
    val target = from.resolve(location) ?: return false
    return target.scheme != from.scheme || target.host != from.host || target.port != from.port
  }
}
