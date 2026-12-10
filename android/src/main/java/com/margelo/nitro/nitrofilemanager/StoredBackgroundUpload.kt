package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import org.json.JSONObject
import java.util.UUID

/** Persisted until the outcome reaches JS, so it survives process death. */
internal data class StoredBackgroundUpload(
  val id: String,
  /** In the library's JobScheduler namespace for uploads. */
  val jobId: Int,
  val url: String,
  val method: String,
  val headers: Map<String, String>,
  /** Read only until the snapshot is complete. */
  val sourceUri: String,
  val mimeType: String?,
  /** Unique per start, so a snapshot no record names is an orphan. */
  val snapshotName: String,
  val multipart: MultipartRequest?,
  val allowMetered: Boolean,
  val state: BackgroundUploadState = BackgroundUploadState.ACTIVE,
  /** Set once the snapshot is complete; the notification's default title. */
  val fileName: String? = null,
  /** Null until the snapshot is complete. */
  val snapshotSize: Long? = null,
  /** Includes a multipart form's boundary. */
  val bodyContentType: String? = null,
  /** Another attempt follows only one that sent more than this. */
  val mostSent: Long = 0,
  val status: Int? = null,
  /** Lowercase names. */
  val responseHeaders: Map<String, String>? = null,
  /** A `FileSystemErrorCode` raw value. */
  val errorCode: String? = null,
  val errorMessage: String? = null,
  val notificationTitle: String? = null,
  val notificationDescription: String? = null,
) {
  fun toRecord() = BackgroundUploadRecord(id, url, state)

  fun result() = BackgroundUploadResult((status ?: 0).toDouble(), responseHeaders.orEmpty())

  fun storedError() = FileSystemException(
    FileSystemErrorCode.entries.firstOrNull { it.rawValue == errorCode } ?: FileSystemErrorCode.UNKNOWN,
    errorMessage ?: "The background upload failed",
  )

  fun notificationText() = TransferNotificationText(notificationTitle, notificationDescription, fileName)

  fun source(): UnifiedFile = UnifiedFileResolver.resolve(sourceUri)

  fun toJson(): String = JSONObject()
    .put("v", VERSION)
    .put("id", id)
    .put("jobId", jobId)
    .put("url", url)
    .put("method", method)
    .put("headers", JSONObject(headers))
    .put("source", sourceUri)
    .put("mimeType", mimeType ?: JSONObject.NULL)
    .put("snapshotName", snapshotName)
    .put("multipart", multipart?.let(::multipartJson) ?: JSONObject.NULL)
    .put("allowMetered", allowMetered)
    .put("state", state.name)
    .put("fileName", fileName ?: JSONObject.NULL)
    .put("snapshotSize", snapshotSize ?: JSONObject.NULL)
    .put("bodyContentType", bodyContentType ?: JSONObject.NULL)
    .put("mostSent", mostSent)
    .put("status", status ?: JSONObject.NULL)
    .put("responseHeaders", responseHeaders?.let { JSONObject(it) } ?: JSONObject.NULL)
    .put("errorCode", errorCode ?: JSONObject.NULL)
    .put("errorMessage", errorMessage ?: JSONObject.NULL)
    .put("notificationTitle", notificationTitle ?: JSONObject.NULL)
    .put("notificationDescription", notificationDescription ?: JSONObject.NULL)
    .toString()

  companion object {
    private const val VERSION = 1

    /** On the JS thread; an empty id, a non-http(s) URL or a bad header is `invalidArgument`. */
    fun draft(sourceUri: String, url: String, request: BackgroundUploadRequest): StoredBackgroundUpload {
      if (request.id.isEmpty()) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A background upload needs a non-empty id")
      }
      val headers = request.headers.orEmpty()
      // Builds the request once, so a bad URL or header rejects now and never inside the job.
      TransferRequests.builder(TransferRequests.url(url), headers)
      return StoredBackgroundUpload(
        id = request.id,
        jobId = 0,
        url = url,
        method = (request.method ?: UploadMethod.POST).name,
        headers = headers,
        sourceUri = sourceUri,
        mimeType = request.mimeType,
        snapshotName = UUID.randomUUID().toString(),
        multipart = request.multipart,
        allowMetered = request.allowMetered ?: true,
        notificationTitle = request.androidNotificationTitle,
        notificationDescription = request.androidNotificationDescription,
      )
    }

    /** Throws for text another version wrote. */
    fun fromJson(text: String): StoredBackgroundUpload {
      val json = JSONObject(text)
      if (json.optInt("v") != VERSION) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Unrecognized background upload record")
      return StoredBackgroundUpload(
        id = json.getString("id"),
        jobId = json.getInt("jobId"),
        url = json.getString("url"),
        method = json.getString("method"),
        headers = strings(json.getJSONObject("headers")),
        sourceUri = json.getString("source"),
        mimeType = text(json, "mimeType"),
        snapshotName = json.getString("snapshotName"),
        multipart = if (json.isNull("multipart")) null else multipart(json.getJSONObject("multipart")),
        allowMetered = json.getBoolean("allowMetered"),
        state = BackgroundUploadState.valueOf(json.getString("state")),
        fileName = text(json, "fileName"),
        snapshotSize = if (json.isNull("snapshotSize")) null else json.getLong("snapshotSize"),
        bodyContentType = text(json, "bodyContentType"),
        mostSent = json.optLong("mostSent"),
        status = if (json.isNull("status")) null else json.getInt("status"),
        responseHeaders = if (json.isNull("responseHeaders")) null else strings(json.getJSONObject("responseHeaders")),
        errorCode = text(json, "errorCode"),
        errorMessage = text(json, "errorMessage"),
        // Absent from a record an older version wrote: isNull is true for a missing key.
        notificationTitle = text(json, "notificationTitle"),
        notificationDescription = text(json, "notificationDescription"),
      )
    }

    private fun multipartJson(multipart: MultipartRequest): JSONObject = JSONObject()
      .put("fieldName", multipart.fieldName ?: JSONObject.NULL)
      .put("fields", multipart.fields?.let { JSONObject(it) } ?: JSONObject.NULL)

    private fun multipart(json: JSONObject) = MultipartRequest(
      fieldName = text(json, "fieldName"),
      fields = if (json.isNull("fields")) null else strings(json.getJSONObject("fields")),
    )

    private fun strings(json: JSONObject): Map<String, String> = json.keys().asSequence().associateWith { json.getString(it) }

    private fun text(json: JSONObject, key: String): String? = if (json.isNull(key)) null else json.getString(key)
  }
}
