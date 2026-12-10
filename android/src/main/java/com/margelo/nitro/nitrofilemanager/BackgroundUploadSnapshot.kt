package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okio.buffer
import okio.sink
import java.io.IOException

/**
 * The whole body `upload` would send, built as `upload` builds it. The source is read only here;
 * once the snapshot is complete it may change or go away.
 */
internal object BackgroundUploadSnapshot {
  private const val OCTET_STREAM = "application/octet-stream"

  /** A failure leaves no snapshot. [beforeRead] runs before each chunk. */
  fun write(record: StoredBackgroundUpload, source: UnifiedFile, beforeRead: () -> Unit): StoredBackgroundUpload {
    beforeRead()
    val metadata = source.fileMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The file to upload does not exist")
    val fileName = source.basename
    val type = (record.mimeType ?: source.mimeType ?: OCTET_STREAM).toMediaTypeOrNull()
    val file = BackgroundUploadSourceBody(source, metadata.size?.takeIf { it >= 0 }, type, beforeRead)
    val body = record.multipart?.let { form(it, fileName, file) } ?: file
    val staging = BackgroundUploadStore.stagingFile(record)
    try {
      val output = try {
        staging.sink()
      } catch (error: IOException) {
        throw BackgroundUploadSnapshotSink.failure(error)
      }
      BackgroundUploadSnapshotSink(output).buffer().use { body.writeTo(it) }
      val snapshot = BackgroundUploadStore.snapshotFile(record)
      if (!staging.renameTo(snapshot)) {
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Cannot store the upload's snapshot")
      }
      return record.copy(
        fileName = fileName,
        snapshotSize = snapshot.length(),
        bodyContentType = body.contentType()?.toString(),
      )
    } catch (error: Throwable) {
      staging.delete()
      throw FileSystemException.convert(error)
    }
  }

  /** The text fields first in key order, then the file part, as `upload` sends them. */
  private fun form(multipart: MultipartRequest, fileName: String, file: RequestBody): RequestBody {
    val form = MultipartBody.Builder().setType(MultipartBody.FORM)
    multipart.fields.orEmpty().toSortedMap().forEach { (name, value) -> form.addFormDataPart(name, value) }
    form.addFormDataPart(multipart.fieldName ?: "file", fileName, file)
    return form.build()
  }
}
