package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import org.json.JSONObject

/**
 * What the library keeps on disk for one background download until its outcome reaches JS: the
 * request, the destination, where its partial file is once the first reply has named it, and the
 * outcome once known. It survives process death; the transfer itself runs in a job.
 */
internal data class StoredBackgroundDownload(
  val id: String,
  /** The id of this download's job in the library's JobScheduler namespace. */
  val jobId: Int,
  val url: String,
  val headers: Map<String, String>,
  val destinationUri: String,
  val destinationIsDirectory: Boolean,
  val overwrite: Boolean,
  val allowMetered: Boolean,
  val state: BackgroundDownloadState = BackgroundDownloadState.ACTIVE,
  /** Encoded [DownloadResumeData]: the destination's name, the partial file and its reply's validator. */
  val resume: String? = null,
  /** The downloaded file once [state] is completed. */
  val resultUri: String? = null,
  /** The `FileSystemErrorCode` spelling once [state] is failed. */
  val errorCode: String? = null,
  val errorMessage: String? = null,
  /** The HTTP status of a failed `httpError`. */
  val httpStatus: Int? = null,
  /** The caller's notification title, which wins over the file's name. */
  val notificationTitle: String? = null,
  /** The caller's line under the notification's title. */
  val notificationDescription: String? = null,
) {
  /** The record JS lists. */
  fun toRecord() = BackgroundDownloadRecord(id, url, state)

  /** The error a failed download rejects with. */
  fun storedError() = FileSystemException(
    FileSystemErrorCode.entries.firstOrNull { it.rawValue == errorCode } ?: FileSystemErrorCode.UNKNOWN,
    errorMessage ?: "The background download failed",
  )

  /** Where the partial file is, once a reply has named it. */
  fun resumeData(): DownloadResumeData? = resume?.let(DownloadResumeData::decode)

  /** The destination file's name: known at once for a File, and after the first reply for a Directory. */
  fun fileName(): String? = resumeData()?.name ?: if (destinationIsDirectory) null else destination().basename

  /** The notification's title and description for this download's job: the caller's, else the file's name. */
  fun notificationText() = TransferNotificationText(notificationTitle, notificationDescription, fileName())

  /** The destination the caller gave. */
  fun destination(): UnifiedFile = UnifiedFileResolver.resolve(destinationUri, destinationIsDirectory)

  /** The next attempt: from the partial file when a reply has named one, else from the start. */
  fun plan(): DownloadPlan {
    val data = resumeData()
    val target = when {
      data != null -> DownloadTarget.Resumed(data, UnifiedFileResolver.resolve(data.folderUri, isDirectory = true))
      destinationIsDirectory -> DownloadTarget.NamedInFolder(destination())
      else -> DownloadTarget.ExactFile(destination())
    }
    return DownloadPlan(TransferRequests.url(url), headers, overwrite, resumable = true, target)
  }

  fun toJson(): String = JSONObject()
    .put("v", VERSION)
    .put("id", id)
    .put("jobId", jobId)
    .put("url", url)
    .put("headers", JSONObject(headers))
    .put("destination", destinationUri)
    .put("destinationIsDirectory", destinationIsDirectory)
    .put("overwrite", overwrite)
    .put("allowMetered", allowMetered)
    .put("state", state.name)
    .put("resume", resume ?: JSONObject.NULL)
    .put("result", resultUri ?: JSONObject.NULL)
    .put("errorCode", errorCode ?: JSONObject.NULL)
    .put("errorMessage", errorMessage ?: JSONObject.NULL)
    .put("httpStatus", httpStatus ?: JSONObject.NULL)
    .put("notificationTitle", notificationTitle ?: JSONObject.NULL)
    .put("notificationDescription", notificationDescription ?: JSONObject.NULL)
    .toString()

  companion object {
    private const val VERSION = 1

    /**
     * Validates a start's inputs on the JS thread and builds its record, without a job id yet.
     * An empty id, a URL that is not http or https, a malformed header and a destination that
     * is not a sandbox entry are `invalidArgument`.
     */
    fun draft(url: String, destination: EntryReference, request: BackgroundDownloadRequest): StoredBackgroundDownload {
      if (request.id.isEmpty()) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A background download needs a non-empty id")
      }
      val target = FileSystemRelocation.target(destination.resolve())
        ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Destination must be a File or Directory from this library")
      if (!AppOwnStorage.contains(target.file)) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A background download's destination must be inside the app's own storage")
      }
      val headers = request.headers.orEmpty()
      // Builds the request once, so a bad URL or header rejects now and never inside the job.
      TransferRequests.builder(TransferRequests.url(url), headers)
      return StoredBackgroundDownload(
        id = request.id,
        jobId = 0,
        url = url,
        headers = headers,
        destinationUri = target.file.uri,
        destinationIsDirectory = target.isDirectory,
        overwrite = request.overwrite ?: false,
        allowMetered = request.allowMetered ?: true,
        notificationTitle = request.androidNotificationTitle,
        notificationDescription = request.androidNotificationDescription,
      )
    }

    /** Reads a record written by [toJson]; throws for text another version wrote. */
    fun fromJson(text: String): StoredBackgroundDownload {
      val json = JSONObject(text)
      if (json.optInt("v") != VERSION) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Unrecognized background download record")
      val headers = json.getJSONObject("headers")
      return StoredBackgroundDownload(
        id = json.getString("id"),
        jobId = json.getInt("jobId"),
        url = json.getString("url"),
        headers = headers.keys().asSequence().associateWith { headers.getString(it) },
        destinationUri = json.getString("destination"),
        destinationIsDirectory = json.getBoolean("destinationIsDirectory"),
        overwrite = json.getBoolean("overwrite"),
        allowMetered = json.getBoolean("allowMetered"),
        state = BackgroundDownloadState.valueOf(json.getString("state")),
        resume = text(json, "resume"),
        resultUri = text(json, "result"),
        errorCode = text(json, "errorCode"),
        errorMessage = text(json, "errorMessage"),
        httpStatus = if (json.isNull("httpStatus")) null else json.getInt("httpStatus"),
        // Absent from a record an older version wrote: isNull is true for a missing key.
        notificationTitle = text(json, "notificationTitle"),
        notificationDescription = text(json, "notificationDescription"),
      )
    }

    private fun text(json: JSONObject, key: String): String? = if (json.isNull(key)) null else json.getString(key)
  }
}
