package com.margelo.nitro.nitrofilemanager.unifiedfile

/** Keeps the backend identity, so the display name is never resolved again. */
data class ChildEntry(val file: UnifiedFile, val name: String, val isDirectory: Boolean)
