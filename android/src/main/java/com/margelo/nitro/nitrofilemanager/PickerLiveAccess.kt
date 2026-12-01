package com.margelo.nitro.nitrofilemanager

import android.content.Intent
import android.net.Uri

/** Process holders are distinct from registrations and survive registry recovery.
 * The lock protects counters against synchronous URI construction and JVM cleanup.
 * It is never held over disk/provider IO. No entry or backend is stored here.
 * Retaining never fails: a holder created while its grant is being released simply
 * has no grant, and its first provider call reports permissionDenied like any
 * host-side revocation. URI strings are not leases. */
internal object PickerLiveAccess {
  private val lock = Any()
  private val roots = mutableMapOf<String, PickerLiveRoot>()
  // Actual access spellings distinguish an exact document grant from its tree's
  // grant. Roots separately aggregate current-workflow flags for descendants.
  private val holders = mutableMapOf<String, Int>()
  private var generation = 0L

  fun retain(uri: Uri): PickerAccessLease {
    val key = uri.toString()
    val rootKey = PickerGrantIdentity.root(uri).toString()
    synchronized(lock) {
      roots.getOrPut(rootKey) { PickerLiveRoot() }.holders++
      holders[key] = (holders[key] ?: 0) + 1
      generation++
    }
    return PickerAccessLease(key)
  }

  fun remember(uri: Uri, flags: Int) {
    val key = PickerGrantIdentity.root(uri).toString()
    synchronized(lock) {
      val root = roots.getOrPut(key) { PickerLiveRoot() }
      val modes = flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
      root.temporaryFlags = root.temporaryFlags or modes
      if (flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION != 0) {
        // Never combine a nonpersistable WRITE from one result with a persistable
        // READ from another into a fictitious persistable read/write permission.
        root.persistableFlags = root.persistableFlags or modes
      }
      generation++
    }
  }

  fun flags(uri: Uri): Int = synchronized(lock) {
    val modes = roots[PickerGrantIdentity.root(uri).toString()]?.persistableFlags ?: 0
    if (modes == 0) 0 else modes or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
  }

  fun release(key: String) {
    val rootKey = PickerGrantIdentity.root(Uri.parse(key)).toString()
    val lastHolder = synchronized(lock) {
      val count = holders[key] ?: return
      val root = checkNotNull(roots[rootKey])
      check(root.holders > 0)
      root.holders--
      if (root.holders == 0) roots.remove(rootKey)
      if (count == 1) holders.remove(key) else holders[key] = count - 1
      generation++
      count == 1
    }
    if (lastHolder) PickerAccessRegistry.scheduleRecovery()
  }

  fun snapshot(): Pair<Long, List<String>> = synchronized(lock) {
    generation to holders.keys.toList()
  }

  /** A release decision is valid only if no holder appeared since the snapshot. */
  fun isUnchanged(observedGeneration: Long): Boolean = synchronized(lock) { generation == observedGeneration }
}
