package com.margelo.nitro.nitrofilemanager

import android.content.Intent

/** Intent flags used to script the grant carried by a picker result. */
internal object PickerTestGrantFlags {
  fun selection(persistable: Boolean): Int {
    var flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    if (persistable) flags = flags or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
    return flags
  }
}
