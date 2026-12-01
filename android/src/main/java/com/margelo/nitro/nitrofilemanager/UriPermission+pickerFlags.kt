package com.margelo.nitro.nitrofilemanager

import android.content.Intent
import android.content.UriPermission

internal fun UriPermission.pickerFlags(): Int =
  (if (isReadPermission) Intent.FLAG_GRANT_READ_URI_PERMISSION else 0) or
    (if (isWritePermission) Intent.FLAG_GRANT_WRITE_URI_PERMISSION else 0)
