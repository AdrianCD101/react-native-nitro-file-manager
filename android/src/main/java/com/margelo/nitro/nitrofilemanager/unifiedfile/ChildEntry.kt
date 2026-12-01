package com.margelo.nitro.nitrofilemanager.unifiedfile

/** One immediate child, retaining its backend identity rather than resolving its display name again. */
data class ChildEntry(val file: UnifiedFile, val name: String, val isDirectory: Boolean)
