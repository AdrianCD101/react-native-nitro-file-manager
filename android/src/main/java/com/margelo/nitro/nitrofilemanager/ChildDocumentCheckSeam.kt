package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean

/**
 * Skips the provider's `isChildDocument` answer, which API 23 to 28 lack, so a current emulator
 * checks a picked-folder hazard as those versions do.
 */
internal object ChildDocumentCheckSeam {
  private val armed = AtomicBoolean(false)
  fun arm() { armed.set(true) }
  fun reset() { armed.set(false) }
  fun take(): Boolean = armed.getAndSet(false)
}
