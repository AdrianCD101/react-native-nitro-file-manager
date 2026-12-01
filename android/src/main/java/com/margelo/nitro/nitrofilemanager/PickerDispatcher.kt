package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Process lifetime: a React runtime reload must not cancel native imports or grant cleanup. */
internal object PickerDispatcher {
  val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  val completion = CoroutineScope(SupervisorJob() + Dispatchers.Default)
}
