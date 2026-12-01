package com.margelo.nitro.nitrofilemanager

import android.content.Intent
import android.net.Uri

/** URI-permission operations used by picker harness controls. */
internal object PickerTestUriPermissions {
  fun grantSelf(uris: Iterable<Uri>, flags: Int) {
    val context = ApplicationContext.application()
    for (uri in uris) {
      context.grantUriPermission(context.packageName, PickerGrantIdentity.root(uri), flags)
    }
  }

  fun revoke(uri: Uri) {
    ApplicationContext.application().revokeUriPermission(
      PickerGrantIdentity.root(uri),
      Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
    )
  }

  fun hasPersistedReadPermission(uri: Uri): Boolean {
    val root = PickerGrantIdentity.root(uri)
    return ApplicationContext.application().contentResolver.persistedUriPermissions
      .any { permission -> permission.uri == root && permission.isReadPermission }
  }

  fun takeHostGrant(uri: Uri) {
    val context = ApplicationContext.application()
    val root = PickerGrantIdentity.root(uri)
    val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    // The host app owns this grant: it holds a persistable permission first, then persists it.
    context.grantUriPermission(context.packageName, root, flags or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    context.contentResolver.takePersistableUriPermission(root, flags)
  }
}
