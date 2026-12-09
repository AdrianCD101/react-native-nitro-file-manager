package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import org.json.JSONObject
import java.util.UUID

/**
 * What the library keeps on disk for one background upload until its outcome reaches JS: the
 * request, the source the snapshot is made from, the snapshot's size and content type once it is
 * complete, and the outcome once known. It survives process death; the transfer itself runs in a
 * job.
 */
internal data class StoredBackgroundUpload(
  val id: String,
  /** The id of this upload's job in the library's JobScheduler namespace for uploads. */
  val jobId: Int,
  val url: String,
  /** The HTTP method's name. */
  val method: String,
  val headers: Map<String, String>,
  /** The file the snapshot is made from. It is read only until the snapshot is complete. */
  val sourceUri: String,
  /** The caller's content type for the file, if any. */
  val mimeType: String?,
  /**
   * The file name of this upload's snapshot, unique to this start: a later start under the same
   * id never shares a file with it, and a snapshot no record names is an orphan.
   */
  val snapshotName: String,
  /** Present for a multipart body; absent for the file's bytes alone. */
  val multipart: MultipartRequest?,
  val allowMetered: Boolean,
  val state: BackgroundUploadState = BackgroundUploadState.ACTIVE,
  /** The source's name, once the snapshot is complete: the notification's title. */
  val fileName: String? = null,
  /** The snapshot's length once it is complete; null while it is still to be written. */
  val snapshotSize: Long? = null,
  /** The request's `Content-Type` once the snapshot is complete, a multipart form's with its boundary. */
  val bodyContentType: String? = null,
  /** The most body bytes a failed attempt sent: another attempt follows only one that sent more. */
  val mostSent: Long = 0,
  /** The reply's status once [state] is completed. */
  val status: Int? = null,
  /** The reply's headers once [state] is completed, with lowercase names. */
  val responseHeaders: Map<String, String>? = null,
  /** The `FileSystemErrorCode` spelling once [state] is failed. */
  val errorCode: String? = null,
  val errorMessage: String? = null,
  /** The caller's notification title, which wins over the file's name. */
  val notificationTitle: String? = null,
  /** The caller's line under the notification's title. */
  val notificationDescription: String? = null,
) {
  /** The record JS lists. */
  fun toRecord() = BackgroundUploadRecord(id, url, state)

  /** The reply a completed upload resolves with. */
  fun result() = BackgroundUploadResult((status ?: 0).toDouble(), responseHeaders.orEmpty())

  /** The error a failed upload rejects with. */
  fun storedError() = FileSystemException(
    FileSystemErrorCode.entries.firstOrNull { it.rawValue == errorCode } ?: FileSystemErrorCode.UNKNOWN,
    errorMessage ?: "The background upload failed",
  )

  /** The notification's title and description for this upload's job: the caller's, else the source's name. */
  fun notificationText() = TransferNotificationText(notificationTitle, notificationDescription, fileName)

  /** The file the snapshot is made from, as a later process finds it. */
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

    /**
     * Validates a start's inputs on the JS thread and builds its record, without a job id yet.
     * An empty id, a URL that is not http or https and a malformed header are `invalidArgument`.
     */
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

    /** Reads a record written by [toJson]; throws for text another version wrote. */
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
