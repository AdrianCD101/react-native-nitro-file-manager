package com.margelo.nitro.nitrofilemanager

import okhttp3.OkHttpClient

/**
 * No OkHttp retry after a connection failure: it would send the body again outside ADR-0036's
 * progress rule.
 */
internal object BackgroundUploadHttp {
  val client: OkHttpClient by lazy { NetworkHttpClient.client.newBuilder().retryOnConnectionFailure(false).build() }
}
