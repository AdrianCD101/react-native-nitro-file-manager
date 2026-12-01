package com.margelo.nitro.nitrofilemanager

import org.json.JSONObject

/** Test seam: the durable records of the last pick and the last grant release that parked at a
 * test hold. Each is written before its hold reads `held`, under that hold's lock, so a process
 * killed while parked leaves it for the relaunched process to read. Only an armed hold writes
 * one; ordinary work never touches these files. The hooks' `reset()` clears them. */
internal object PickerHoldRecords {
  private val pick = PickerHoldRecordFile("pick-hold")
  private val grantRelease = PickerHoldRecordFile("grant-release-hold")

  fun recordPick(stage: PickHoldStage, requestId: String?) {
    pick.write(stamped(JSONObject().put("stage", stage.name).put("requestId", requestId ?: JSONObject.NULL)))
  }

  fun readPick(): PickHoldRecord? {
    val json = pick.read() ?: return null
    return parsed("pick-hold") {
      val requestId = if (json.isNull("requestId")) null else json.getString("requestId")
      PickHoldRecord(stage = PickHoldStage.valueOf(json.getString("stage")), requestId = requestId, process = process(json))
    }
  }

  fun clearPick() = pick.clear()

  fun recordGrantRelease(grantUri: String) {
    grantRelease.write(stamped(JSONObject().put("grantUri", grantUri)))
  }

  fun readGrantRelease(): GrantReleaseHoldRecord? {
    val json = grantRelease.read() ?: return null
    return parsed("grant-release-hold") { GrantReleaseHoldRecord(grantUri = json.getString("grantUri"), process = process(json)) }
  }

  fun clearGrantRelease() = grantRelease.clear()

  private fun stamped(json: JSONObject): JSONObject {
    val identity = NativeProcessWitness.identity
    return json.put("version", 1).put("processId", identity.id).put("pid", identity.pid)
  }

  private fun process(json: JSONObject) = NativeProcessIdentity(id = json.getString("processId"), pid = json.getDouble("pid"))

  private fun <T> parsed(name: String, read: () -> T): T {
    try {
      return read()
    } catch (error: Throwable) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The $name record is malformed", error)
    }
  }
}
