package com.margelo.nitro.nitrofilemanager

/** A registration and its optional durable grant identity, stored separately from grant ownership. */
internal data class PersistedEntry(val uri: String, val isDirectory: Boolean, val grant: String?, val basename: String? = null)
