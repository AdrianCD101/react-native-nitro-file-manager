package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.content.Intent
import android.content.UriPermission
import android.net.Uri
import android.provider.DocumentsContract
import android.util.Log

/** Durable grant transitions, serialized with registration writes on the registry IO owner. */
internal class PickerGrantManager(private val store: PickerRegistrationStore, private val resolver: ContentResolver) {
  fun acquire(entry: Uri): PickerDurableAccess {
    val root = PickerGrantIdentity.root(entry)
    val resultFlags = PickerLiveAccess.flags(root)
    val grantedFlags = resultFlags and MODES
    // No fresh persistable result: a verified existing durable grant can still register.
    if (resultFlags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION == 0 || grantedFlags and READ == 0) {
      val access = existingGrant(entry) ?: throw denied()
      rememberBorrowed(access.grantUri.toString())
      return access
    }
    val key = root.toString()
    val beforePermission = livePermission(root)
    val before = beforePermission?.pickerFlags() ?: 0
    val saved = store.state.grants[key] ?: PickerGrantRecord()
    // A host refresh/reacquisition changes persistedTime. Conservatively relinquish
    // our claim to those bits instead of later revoking a newly host-owned grant.
    val record = if (saved.pendingFlags == 0 && saved.persistedTime != beforePermission?.persistedTime) {
      saved.copy(ownedFlags = 0, persistedTime = beforePermission?.persistedTime)
    } else saved
    val missing = grantedFlags and before.inv()
    if (missing != 0) {
      // Only bits missing before our take are ours. Persist the obligation FIRST so
      // process death after take but before registration cannot strand an untracked grant.
      val planned = record.copy(pendingFlags = record.pendingFlags or missing)
      store.commit(store.state.copy(grants = store.state.grants + (key to planned)))
      takePersistable(root, grantedFlags)
    }
    val permission = livePermission(root)
    val live = permission?.pickerFlags() ?: 0
    if (live and grantedFlags != grantedFlags || live and READ == 0) throw denied()
    val planned = if (missing != 0) checkNotNull(store.state.grants[key]) else record
    val acquired = planned.copy(ownedFlags = planned.ownedFlags or (planned.pendingFlags and live), pendingFlags = 0, persistedTime = permission?.persistedTime)
    store.commit(store.state.copy(grants = store.state.grants + (key to acquired)))
    return PickerDurableAccess(root, entry)
  }

  private fun takePersistable(root: Uri, flags: Int) {
    try {
      resolver.takePersistableUriPermission(root, flags)
      PickerTestSeams.grantAcquired(root.toString())
    } catch (error: SecurityException) {
      throw denied(error)
    } catch (error: UnsupportedOperationException) {
      throw denied(error)
    } catch (error: IllegalArgumentException) {
      throw denied(error)
    }
  }

  fun verify(key: String, entry: Uri) {
    val root = Uri.parse(key)
    // Membership was verified when the registration was committed. Probe the entry
    // separately afterward so deletion is not misreported as revoked permission.
    if (liveFlags(root) and READ != 0) return
    // Providers such as ExternalStorageProvider revoke a document's grants when it is
    // deleted, so a missing grant alone cannot tell deletion from revocation.
    if (isDeleted(root, entry)) throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The saved entry no longer exists")
    throw denied()
  }

  /** True only when the provider positively reports the entry absent: directly, when it
   * still answers this app, or through another live tree grant of the same provider whose
   * root still exists. A refusal proves nothing, so revoked access stays permissionDenied. */
  private fun isDeleted(grant: Uri, entry: Uri): Boolean {
    val id = PickerGrantIdentity.documentId(entry) ?: return false
    presence(entry)?.let { return !it }
    for (permission in resolver.persistedUriPermissions) {
      val tree = permission.uri
      if (!permission.isReadPermission || tree == grant || tree.authority != entry.authority || !PickerGrantIdentity.isTreeRoot(tree)) continue
      if (presence(DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))) != true) continue
      presence(DocumentsContract.buildDocumentUriUsingTree(tree, id))?.let { return !it }
    }
    return false
  }

  /** Whether the provider reports the document present, or null when it refuses. As in
   * SAFDocumentQuery.row, no cursor (DocumentsProvider's answer to FileNotFoundException) or
   * no row is absent, and so is IllegalArgumentException: ExternalStorageProvider's
   * descendant check throws it for a missing document. Its own rule differs from row's for the
   * rest: a refusal (SecurityException, UnsupportedOperationException) is null rather than
   * permissionDenied, and any other exception propagates. */
  private fun presence(document: Uri): Boolean? = try {
    resolver.query(document, ID_COLUMN, null, null, null)?.use { it.moveToFirst() } ?: false
  } catch (_: SecurityException) {
    null
  } catch (_: IllegalArgumentException) {
    false
  } catch (_: UnsupportedOperationException) {
    null
  }

  private fun existingGrant(entry: Uri): PickerDurableAccess? {
    val permissions = resolver.persistedUriPermissions.filter { it.isReadPermission }
    val exact = permissions.firstOrNull { PickerGrantIdentity.coversAccess(it.uri, entry) }
    if (exact != null) return PickerDurableAccess(exact.uri, entry)
    var failure: Throwable? = null
    for (permission in permissions) {
      try {
        val access = PickerGrantIdentity.findAccess(permission.uri, entry, resolver)
        if (access != null) return access
      } catch (error: Throwable) { if (failure == null) failure = error }
    }
    failure?.let { throw denied(it) }
    return null
  }

  suspend fun recover() {
    for (key in store.state.grants.keys.toList()) {
      if (store.state.entries.values.any { it.grant == key }) continue
      try {
        releaseUnused(key)
      } catch (error: Throwable) {
        // The durable record remains a release obligation, retried on later access/GC/startup.
        Log.w("NitroFileManager", "Deferred picker grant release remains pending", error)
      }
    }
  }

  private suspend fun releaseUnused(key: String) {
    store.ensureDurable()
    if (store.state.entries.values.any { it.grant == key }) return
    val grant = Uri.parse(key)
    val record = store.state.grants[key] ?: return
    ScopedHoldSeams.passGrantRelease(key) // Test seam: an unreferenced obligation, nothing released yet.
    // Holders appearing after the generation check have no grant and fail at their
    // first provider call; the check only avoids releasing under a KNOWN live holder.
    // A changed generation defers the release to the next recovery pass.
    repeat(RELEASE_ATTEMPTS) {
      val (generation, holders) = PickerLiveAccess.snapshot()
      if (holders.any { PickerGrantIdentity.coversAccess(grant, Uri.parse(it)) }) return
      val permission = livePermission(grant)
      val releasing = releasableFlags(record, permission)
      if (!PickerLiveAccess.isUnchanged(generation)) return@repeat
      if (releasing != 0) {
        resolver.releasePersistableUriPermission(grant, releasing)
        if (liveFlags(grant) and releasing != 0) {
          throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider did not release the saved grant")
        }
        PickerTestSeams.grantReleased(key)
      }
      store.commit(store.state.copy(grants = store.state.grants - key))
      return
    }
  }

  /** Bits we own or still owe, unless a host refresh since our take makes the grant theirs. */
  private fun releasableFlags(record: PickerGrantRecord, permission: UriPermission?): Int {
    val hostRefreshed = record.pendingFlags == 0 && record.persistedTime != permission?.persistedTime
    val owned = if (hostRefreshed) 0 else record.ownedFlags or record.pendingFlags
    return (permission?.pickerFlags() ?: 0) and owned
  }

  private fun rememberBorrowed(key: String) {
    if (!store.state.grants.containsKey(key)) {
      store.commit(store.state.copy(grants = store.state.grants + (key to PickerGrantRecord())))
    }
  }

  private fun livePermission(uri: Uri) = resolver.persistedUriPermissions.firstOrNull { it.uri == uri }
  private fun liveFlags(uri: Uri): Int = livePermission(uri)?.pickerFlags() ?: 0
  private fun denied(cause: Throwable? = null) = FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "Durable access is unavailable or revoked; pick this entry again", cause)

  private companion object {
    const val READ = Intent.FLAG_GRANT_READ_URI_PERMISSION
    const val MODES = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    const val RELEASE_ATTEMPTS = 3
    val ID_COLUMN = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
  }
}
