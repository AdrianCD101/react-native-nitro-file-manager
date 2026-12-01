package com.margelo.nitro.nitrofilemanager

import android.content.Context
import com.margelo.nitro.NitroModules

/** The Application context for process-owned provider and filesystem work. Never a React
 * context: imports, grant cleanup, and content resolvers outlive a runtime reload. */
internal object ApplicationContext {
  @Volatile private var cached: Context? = null
  fun application(): Context {
    cached?.let { return it }
    val context = NitroModules.applicationContext?.applicationContext
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "The application context is unavailable")
    cached = context
    return context
  }

  /** A component the system started without React, such as a job service, supplies the context. */
  fun adopt(context: Context) {
    if (cached == null) cached = context.applicationContext
  }
}
