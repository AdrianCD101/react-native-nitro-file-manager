package com.margelo.nitro.nitrofilemanager

import okhttp3.OkHttpClient

/**
 * The OkHttp client of background uploads: the shared client without OkHttp's own retry after a
 * connection failure, which would send the body again outside ADR-0036's progress rule. Created
 * on first use.
 */
internal object BackgroundUploadHttp {
  val client: OkHttpClient by lazy { NetworkHttpClient.client.newBuilder().retryOnConnectionFailure(false).build() }
}
