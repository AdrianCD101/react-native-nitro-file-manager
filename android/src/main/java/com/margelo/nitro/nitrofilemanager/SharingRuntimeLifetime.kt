package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.NitroModules
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/** Weak operation ownership, independent from process-owned provider work. */
internal class SharingRuntimeLifetime {
  private val context = WeakReference(NitroModules.applicationContext)
  private val lock = Any()
  private var active = true
  private val operations = WeakHashMap<HybridSharingOperation, Unit>()

  init {
    SharingTestSeams.attach(context.get())
    val previous = synchronized(lifetimes) {
      val old = lifetimes.keys.filter { it.context.get() !== context.get() }
      lifetimes[this] = Unit
      old
    }
    previous.forEach { it.invalidate() }
  }

  val isActive: Boolean get() = synchronized(lock) {
    active && context.get()?.let { it === NitroModules.applicationContext && it.hasActiveReactInstance() } == true
  }

  fun track(operation: HybridSharingOperation) {
    synchronized(lock) {
      if (!active) throw FileSystemException(FileSystemErrorCode.CANCELLED, "The sharing runtime has ended")
      operations[operation] = Unit
    }
  }

  fun invalidate() {
    val pending = synchronized(lock) {
      active = false
      operations.keys.toList().also { operations.clear() }
    }
    pending.forEach { it.abandon() }
  }

  companion object {
    private val lifetimes = WeakHashMap<SharingRuntimeLifetime, Unit>()
  }
}
