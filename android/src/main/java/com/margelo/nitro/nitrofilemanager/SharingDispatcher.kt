package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Workers survive JS cancellation so blocked provider calls still unwind and clean up. */
internal object SharingDispatcher {
  val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  val main = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  val completion = CoroutineScope(SupervisorJob() + Dispatchers.Default)
}
