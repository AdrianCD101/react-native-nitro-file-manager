package com.margelo.nitro.nitrofilemanager

import android.content.Context
import org.json.JSONObject
import java.io.File

/** Used only by PickerAccessRegistry's serial IO owner. State changes after durable write.
 * noBackupFilesDir prevents restoring URI registrations without their device-local OS grants. */
internal class PickerRegistrationStore(context: Context) {
  private val directory = File(context.noBackupFilesDir, "nfm-picker-v2")
  private val file: PickerDurableFile
  var state: PickerRegistryState
    private set
  private var uncertainWrite = false

  init {
    file = PickerDurableFile(directory)
    state = read()
  }

  fun commit(next: PickerRegistryState) {
    val entries = JSONObject()
    next.entries.forEach { (id, entry) ->
      entries.put(id, JSONObject().put("uri", entry.uri).put("directory", entry.isDirectory).put("grant", entry.grant ?: JSONObject.NULL)
        .put("basename", entry.basename ?: JSONObject.NULL))
    }
    val grants = JSONObject()
    next.grants.forEach { (uri, grant) ->
      grants.put(uri, JSONObject().put("owned", grant.ownedFlags).put("pending", grant.pendingFlags).put("persistedTime", grant.persistedTime ?: JSONObject.NULL))
    }
    val bytes = JSONObject().put("version", 2).put("entries", entries).put("grants", grants).toString().toByteArray(Charsets.UTF_8)
    PickerTestSeams.registryCommitWillStart()
    uncertainWrite = true
    try {
      file.write(bytes)
    } catch (error: Throwable) {
      // If the final directory sync failed after rename, reflect what is actually
      // readable while still rejecting the mutation; never retain fictitious state.
      try { state = read() } catch (readError: Throwable) { error.addSuppressed(readError) }
      throw error
    }
    state = next
    uncertainWrite = false
  }

  /** A readable rename is not necessarily durable when its final fsync failed.
   * Re-establish durability before treating a prior missing ID as forgotten or
   * performing any native grant acquisition/release based on that snapshot. */
  fun ensureDurable() {
    if (!uncertainWrite) return
    state = read()
    commit(state)
  }

  private fun read(): PickerRegistryState {
    val bytes = file.read() ?: return PickerRegistryState()
    try {
      val json = JSONObject(String(bytes, Charsets.UTF_8))
      check(json.getInt("version") == 2)
      val entries = mutableMapOf<String, PersistedEntry>()
      val savedEntries = json.getJSONObject("entries")
      for (id in savedEntries.keys()) {
        PickerToken.decode(PickerToken.encode(id))
        val entry = savedEntries.getJSONObject(id)
        entries[id] = PersistedEntry(entry.getString("uri"), entry.getBoolean("directory"),
          if (entry.isNull("grant")) null else entry.getString("grant"),
          if (entry.isNull("basename")) null else entry.getString("basename"))
      }
      val grants = mutableMapOf<String, PickerGrantRecord>()
      val savedGrants = json.getJSONObject("grants")
      for (uri in savedGrants.keys()) {
        val grant = savedGrants.getJSONObject(uri)
        val owned = grant.getInt("owned")
        val pending = grant.getInt("pending")
        check(owned and 3 == owned && pending and 3 == pending)
        grants[uri] = PickerGrantRecord(owned, pending, if (grant.isNull("persistedTime")) null else grant.getLong("persistedTime"))
      }
      check(entries.values.all { it.grant == null || grants.containsKey(it.grant) })
      return PickerRegistryState(entries, grants)
    } catch (error: Throwable) {
      // Never reset a damaged store: that could lose both registrations and release obligations.
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Could not read picker registrations", error)
    }
  }
}
