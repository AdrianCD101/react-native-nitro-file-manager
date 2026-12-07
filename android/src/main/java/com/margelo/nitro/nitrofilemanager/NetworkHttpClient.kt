package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.OkHttpClient

/**
 * One OkHttp client with platform defaults: redirects followed within the request's origin and
 * stopped at another one ([CrossOriginRedirects]), certificates validated, OkHttp's idle
 * timeouts. It is created on first use, so an app that never transfers never loads it.
 * Transfers run on their own scope, not the four-wide file dispatcher, so a long download never
 * holds up file work.
 */
internal object NetworkHttpClient {
  val client: OkHttpClient by lazy { CrossOriginRedirects.install(OkHttpClient.Builder()).build() }

  val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
}
