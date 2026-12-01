package com.margelo.nitro.nitrofilemanager

import java.util.concurrent.atomic.AtomicBoolean

/**
 * JS arms a skip of the provider's `isChildDocument` answer, which Android 6 to 9 (API 23 to 28)
 * do not have. The next picked-folder hazard check claims it, so a current emulator checks as
 * those versions do.
 */
internal object ChildDocumentCheckSeam {
  private val armed = AtomicBoolean(false)
  fun arm() { armed.set(true) }
  fun reset() { armed.set(false) }
  fun take(): Boolean = armed.getAndSet(false)
}
