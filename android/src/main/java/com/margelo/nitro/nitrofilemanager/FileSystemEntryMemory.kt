package com.margelo.nitro.nitrofilemanager

/**
 * Each entry holds 3 JNI global references and ART aborts past 51,200 (about 17,000 entries).
 * Hermes counts an unsized entry as a few dozen bytes, so this size makes it collect in time.
 */
internal const val ENTRY_MEMORY_SIZE: Long = 4L * 1024
