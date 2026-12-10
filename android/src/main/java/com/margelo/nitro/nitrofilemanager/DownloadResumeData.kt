package com.margelo.nitro.nitrofilemanager

import android.util.Base64
import org.json.JSONException
import org.json.JSONObject

/**
 * JSON, then base64, so the app stores one string. Decoding rejects text the other platform or
 * another version made.
 */
internal class DownloadResumeData(
  val url: String,
  val headers: Map<String, String>,
  val folderUri: String,
  val name: String,
  val partialName: String,
  val overwrite: Boolean,
  /** The partial reply's strong `ETag` or `Last-Modified`; null when it had neither. */
  val validator: String?,
) {
  fun encoded(): String {
    val json = JSONObject()
      .put("v", VERSION)
      .put("platform", PLATFORM)
      .put("url", url)
      .put("headers", JSONObject(headers))
      .put("folder", folderUri)
      .put("name", name)
      .put("partial", partialName)
      .put("overwrite", overwrite)
      .put("validator", validator ?: JSONObject.NULL)
    return Base64.encodeToString(json.toString().toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
  }

  companion object {
    private const val VERSION = 1
    private const val PLATFORM = "android"

    fun decode(value: String): DownloadResumeData {
      val json = try {
        JSONObject(String(Base64.decode(value, Base64.NO_WRAP), Charsets.UTF_8))
      } catch (_: IllegalArgumentException) {
        throw unrecognized()
      } catch (_: JSONException) {
        throw unrecognized()
      }
      if (json.optString("platform") != PLATFORM || json.optInt("v") != VERSION) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Resume data was made by another platform or version")
      }
      val data = try {
        fields(json)
      } catch (_: JSONException) {
        throw unrecognized()
      }
      // The names are joined to the folder, so they must stay one path component inside it.
      try {
        FileSystemEntryName.validate(data.name)
        FileSystemEntryName.validate(data.partialName)
      } catch (_: FileSystemException) {
        throw unrecognized()
      }
      if (!data.partialName.startsWith(DownloadPlacement.PARTIAL_PREFIX)) throw unrecognized()
      return data
    }

    private fun fields(json: JSONObject): DownloadResumeData {
      val headers = json.getJSONObject("headers")
      return DownloadResumeData(
        url = json.getString("url"),
        headers = headers.keys().asSequence().associateWith { headers.getString(it) },
        folderUri = json.getString("folder"),
        name = json.getString("name"),
        partialName = json.getString("partial"),
        overwrite = json.getBoolean("overwrite"),
        validator = if (json.isNull("validator")) null else json.getString("validator"),
      )
    }

    private fun unrecognized() = FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Unrecognized resume data")
  }
}
