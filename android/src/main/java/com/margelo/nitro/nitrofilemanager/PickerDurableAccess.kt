package com.margelo.nitro.nitrofilemanager

import android.net.Uri

/** The OS grant identity and the URI spelling that actually exercises that grant. */
internal data class PickerDurableAccess(val grantUri: Uri, val entryUri: Uri)
