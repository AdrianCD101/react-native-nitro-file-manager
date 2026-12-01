package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean

/** JS arms the next move's cross-volume fault; the next `file://` rename attempt claims it. */
internal object MoveAcrossVolumesSeam {
  private val armed = AtomicBoolean(false)
  fun arm() { armed.set(true) }
  fun reset() { armed.set(false) }
  fun take(): Boolean = armed.getAndSet(false)
}
