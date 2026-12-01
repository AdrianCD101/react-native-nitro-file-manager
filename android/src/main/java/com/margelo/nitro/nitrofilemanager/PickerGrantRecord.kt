package com.margelo.nitro.nitrofilemanager

/** pendingFlags is a write-ahead acquisition obligation. Either mask must eventually
 * be released when registrations and process holders are both gone. Host-owned bits
 * are never included. persistedTime detects later host refreshes/reacquisitions.
 * A release retains this record until the OS confirms removal. */
internal data class PickerGrantRecord(val ownedFlags: Int = 0, val pendingFlags: Int = 0, val persistedTime: Long? = null)
