package com.margelo.nitro.nitrofilemanager

import com.facebook.react.bridge.ReactApplicationContext
import com.margelo.nitro.NitroModules
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/** Only chooser/import operations are abandoned on runtime replacement. Backend leases
 * and other native IO are process-owned and deliberately unaffected by this registry. */
internal object PickerRuntimeOperations {
  private val lock = Any()
  private val operations = WeakHashMap<HybridPickerOperation, WeakReference<ReactApplicationContext>>()

  fun track(operation: HybridPickerOperation) {
    val context = NitroModules.applicationContext
      ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "The application context is unavailable")
    synchronized(lock) { operations[operation] = WeakReference(context) }
    contextChanged()
  }

  fun isCurrent(operation: HybridPickerOperation): Boolean = synchronized(lock) {
    val owner = operations[operation] ?: return@synchronized true
    owner.get()?.let { it === NitroModules.applicationContext && it.hasActiveReactInstance() } ?: false
  }

  fun contextChanged() {
    val current = NitroModules.applicationContext
    val abandoned = synchronized(lock) {
      operations.entries.filter { it.value.get() !== current }.map { it.key }
    }
    abandoned.forEach { it.cancel() }
  }

  fun finished(operation: HybridPickerOperation) { synchronized(lock) { operations.remove(operation) } }
}
