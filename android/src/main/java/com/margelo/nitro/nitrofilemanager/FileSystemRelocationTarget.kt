package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Captured backend and kind of a relocation destination HybridObject. */
internal data class FileSystemRelocationTarget(val file: UnifiedFile, val isDirectory: Boolean)
