package com.margelo.nitro.nitrofilemanager

/**
 * [pendingFlags] is written ahead; both masks (never host bits) are released once nothing uses
 * them. [persistedTime] detects host refreshes. Kept until the OS confirms the release.
 */
internal data class PickerGrantRecord(val ownedFlags: Int = 0, val pendingFlags: Int = 0, val persistedTime: Long? = null)
