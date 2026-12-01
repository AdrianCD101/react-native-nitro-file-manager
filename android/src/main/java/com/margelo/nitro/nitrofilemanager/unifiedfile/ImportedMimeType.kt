package com.margelo.nitro.nitrofilemanager.unifiedfile

/** Presence means the import observed provider MIME metadata, even when its value
 * was missing. A null value must not enable filename-extension inference. */
internal data class ImportedMimeType(val value: String?)
