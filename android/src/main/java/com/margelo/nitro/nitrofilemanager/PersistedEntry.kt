package com.margelo.nitro.nitrofilemanager

/** A registration and its durable grant identity, stored apart from grant ownership. */
internal data class PersistedEntry(val uri: String, val isDirectory: Boolean, val grant: String?, val basename: String? = null)
