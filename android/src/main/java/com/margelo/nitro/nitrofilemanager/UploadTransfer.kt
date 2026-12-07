package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.Response
import java.io.IOException

/**
 * One upload, run to its end on [NetworkHttpClient.scope]. It resolves with the reply for any
 * status. The operation commits once the reply has arrived, so an abort after that is too late.
 */
internal class UploadTransfer(
  private val operation: HybridTransferOperation,
  private val source: UnifiedFile,
  private val url: HttpUrl,
  private val request: UploadRequest,
  private val holds: TransferHolds,
  private val progress: TransferProgressReporter?,
) {
  fun run(): UploadResult {
    val body = CountingRequestBody(body()) { sent ->
      progress?.update(sent)
      holds.afterChunk()
    }
    progress?.start(0, body.contentLength().takeIf { it >= 0 })
    val method = (request.method ?: UploadMethod.POST).name
    val httpRequest = TransferRequests.builder(url, request.headers).method(method, body).build()
    TransferCalls.execute(httpRequest, operation).use { response ->
      val text = text(response)
      operation.commit()
      holds.beforeSettle()
      progress?.finish()
      return UploadResult(response.code.toDouble(), lowercased(response.headers), text)
    }
  }

  /** The file's bytes alone, or a multipart form with the text fields first in key order. */
  private fun body(): RequestBody {
    val metadata = source.fileMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The file to upload does not exist")
    val type = (request.mimeType ?: source.mimeType ?: OCTET_STREAM).toMediaTypeOrNull()
    val file = UnifiedFileRequestBody(source, metadata.size?.takeIf { it >= 0 }, type, operation)
    val multipart = request.multipart ?: return file
    val form = MultipartBody.Builder().setType(MultipartBody.FORM)
    multipart.fields.orEmpty().toSortedMap().forEach { (name, value) -> form.addFormDataPart(name, value) }
    form.addFormDataPart(multipart.fieldName ?: "file", source.basename, file)
    return form.build()
  }

  /** The reply's body, kept in memory, so one over [REPLY_LIMIT] is `networkError`. */
  private fun text(response: Response): String = try {
    val body = response.body
    if (body != null && body.source().request(REPLY_LIMIT + 1)) {
      throw FileSystemException(FileSystemErrorCode.NETWORK_ERROR, "The reply's body is larger than 16 MiB")
    }
    body?.string() ?: ""
  } catch (error: IOException) {
    TransferCalls.networkFailure(error, operation)
  }

  /** Lowercase names; a repeated header's values joined with `, `. */
  private fun lowercased(headers: Headers): Map<String, String> =
    headers.names().associate { name -> name.lowercase() to headers.values(name).joinToString(", ") }

  private companion object {
    const val OCTET_STREAM = "application/octet-stream"
    const val REPLY_LIMIT = 16L * 1024 * 1024
  }
}
