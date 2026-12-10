package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.OkHttpClient

/**
 * Created on first use; redirects stop at another origin ([CrossOriginRedirects]). Transfers run
 * on their own scope, not the four-wide file dispatcher, so a download never holds up file work.
 */
internal object NetworkHttpClient {
  val client: OkHttpClient by lazy { CrossOriginRedirects.install(OkHttpClient.Builder()).build() }

  val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
}
