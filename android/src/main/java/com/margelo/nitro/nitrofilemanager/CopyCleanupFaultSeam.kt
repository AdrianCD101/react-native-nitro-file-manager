package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean

/** JS arms the next copy's fault; the copy worker owns it once claimed. */
internal object CopyCleanupFaultSeam {
  private val armed = AtomicBoolean(false)
  fun arm() { armed.set(true) }
  fun reset() { armed.set(false) }
  fun take(): Boolean = armed.getAndSet(false)
}
