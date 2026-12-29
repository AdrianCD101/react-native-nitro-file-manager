package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleBackend
import okhttp3.Headers
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer

/**
 * The body goes to a partial file swapped in after the operation commits, so a later abort is too
 * late. A failed download removes its partial file unless resumable, which records resume data.
 */
internal class DownloadTransfer(
  private val operation: HybridTransferOperation,
  private val plan: DownloadPlan,
  private val holds: TransferHolds,
  private val progress: TransferProgressReporter?,
  /** Called for a resumable download once the partial file is open, and emptied when starting over. */
  private val onResumeData: ((DownloadResumeData) -> Unit)? = null,
  /** Called before the body's first byte is written. */
  private val onPlaced: ((DownloadResumeData) -> Unit)? = null,
) {
  private val resumed = plan.target as? DownloadTarget.Resumed
  /** Known from the start when resumed, otherwise once the reply has named the file. */
  private var placement: DownloadPlacement? = resumed?.let { DownloadPlacement.resumed(it.folder, it.data) }
  /** The validator of the reply the partial file holds. */
  private var validator: String? = resumed?.data?.validator

  /** Past the install's point of no return; a failure after that kept the complete file. */
  val committed: Boolean get() = placement?.committed == true

  fun run(): HybridFileSpec {
    try {
      return transfer()
    } catch (error: Throwable) {
      throw failure(error)
    }
  }

  private fun transfer(): HybridFileSpec {
    checkBeforeRequest()
    val placed = download(resumeOffset())
    placed.install(plan.overwrite, operation)
    holds.beforeSettle()
    progress?.finish()
    return HybridFile(placed.destination)
  }

  /** Starts over from byte 0 when the reply is about another version of the file. */
  private fun download(offset: Long): DownloadPlacement {
    val own = ownHeaders(offset)
    val placed = DownloadRedirects.execute(request(own), own, operation).use { response ->
      if (DownloadReply.isOtherVersion(response, offset, validator)) null else receive(response, offset)
    }
    return placed ?: download(0)
  }

  /** Destination problems that need no reply reject before any request. */
  private fun checkBeforeRequest() {
    when (val target = plan.target) {
      is DownloadTarget.ExactFile -> {
        DownloadConflicts.checkFolder(target.file)
        DownloadConflicts.check(target.file, plan.overwrite)
        if (plan.resumable && DownloadPlacement.isBareDocument(target.file)) {
          throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A picked document without its folder has no room for a partial file")
        }
      }
      is DownloadTarget.NamedInFolder -> target.folder.directoryMetadata()
        ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The destination folder does not exist")
      is DownloadTarget.Resumed -> placement?.let { DownloadConflicts.check(it.destination, plan.overwrite) }
    }
  }

  private fun resumeOffset(): Long {
    val placed = placement ?: return 0
    if (validator == null) return 0
    return placed.partialLength() ?: 0
  }

  /** The headers this library adds, which also go to another origin. */
  private fun ownHeaders(offset: Long): Headers {
    // Byte offsets must count the file itself, not a compressed encoding of it.
    val headers = Headers.Builder().set("Accept-Encoding", "identity")
    val validator = validator
    if (offset > 0 && validator != null) {
      headers.set("Range", "bytes=$offset-").set("If-Range", validator)
    }
    return headers.build()
  }

  private fun request(own: Headers): Request {
    val request = TransferRequests.builder(plan.url, plan.headers).build()
    val builder = request.newBuilder()
    own.forEach { (name, value) -> builder.header(name, value) }
    // At the origin they named, the caller may choose the encoding.
    request.header("Accept-Encoding")?.let { builder.header("Accept-Encoding", it) }
    return builder.build()
  }

  private fun receive(response: Response, offset: Long): DownloadPlacement {
    val known = placement
    if (known != null && DownloadReply.isAlreadyComplete(response, offset)) {
      progress?.start(offset, offset)
      return known
    }
    if (!response.isSuccessful) {
      operation.recordStatus(response.code)
      throw FileSystemException(FileSystemErrorCode.HTTP_ERROR, "HTTP ${response.code}")
    }
    val reply = DownloadReply.of(response, offset)
    val placed = known ?: place(reply.name)
    placement = placed
    validator = if (reply.continues) reply.validator ?: validator else reply.validator
    onPlaced?.let { notify -> resumeData(placed)?.let(notify) }
    val body = response.body ?: throw FileSystemException(FileSystemErrorCode.NETWORK_ERROR, "The reply had no body")
    val start = if (reply.continues) offset else 0
    progress?.start(start, reply.total)
    val sink = placed.open(reply.continues)
    try {
      if (plan.resumable) onResumeData?.let { notify -> resumeData(placed)?.let(notify) }
      write(body, sink, start)
    } finally {
      sink.close()
    }
    return placed
  }

  private fun place(name: String): DownloadPlacement = when (val target = plan.target) {
    is DownloadTarget.ExactFile -> DownloadPlacement.beside(target.file)
    is DownloadTarget.NamedInFolder -> {
      FileSystemEntryName.validate(name)
      val file = target.folder.child(name, isDirectory = false)
      DownloadConflicts.check(file, plan.overwrite)
      DownloadPlacement.beside(file)
    }
    is DownloadTarget.Resumed -> DownloadPlacement.resumed(target.folder, target.data)
  }

  private fun write(body: ResponseBody, sink: FileHandleBackend, start: Long) {
    val buffer = ByteArray(CHUNK_BYTES)
    var done = start
    body.byteStream().use { stream ->
      while (true) {
        operation.requireActive()
        val count = read(stream, buffer)
        if (count < 0) return
        sink.write(ArrayBuffer.copy(ByteBuffer.wrap(buffer, 0, count)))
        done += count
        progress?.update(done)
        holds.afterChunk()
      }
    }
  }

  private fun read(stream: InputStream, buffer: ByteArray): Int = try {
    stream.read(buffer)
  } catch (error: IOException) {
    TransferCalls.networkFailure(error, operation)
  }

  /** Runs cleanup first; a committed install keeps its partial file and names it in the error. */
  private fun failure(error: Throwable): FileSystemException {
    val failure = operation.rejection(error)
    val placed = placement ?: return failure
    if (placed.inPlace) return failure
    if (plan.resumable) keep(placed)
    if (placed.committed) return retained(failure, placed)
    if (plan.resumable) return failure
    try {
      placed.discard()
      return failure
    } catch (cleanup: Throwable) {
      return failure.appendingCleanupFailure(cleanup, "partial file cleanup failed")
    }
  }

  private fun retained(failure: FileSystemException, placed: DownloadPlacement): FileSystemException {
    if (failure.detail.contains("retained as")) return failure
    return FileSystemException(failure.code, "${failure.detail}; completed download retained as '${placed.partialName}'", failure)
  }

  private fun keep(placed: DownloadPlacement) {
    val exists = try {
      placed.partialLength() != null
    } catch (_: Throwable) {
      false
    }
    if (!exists) return
    resumeData(placed)?.let { operation.recordResumeData(it.encoded()) }
  }

  /** Null when the destination has no folder. */
  private fun resumeData(placed: DownloadPlacement): DownloadResumeData? {
    val folderUri = resumed?.data?.folderUri ?: placed.destination.parentUri ?: return null
    return DownloadResumeData(
      url = plan.url.toString(),
      headers = plan.headers,
      folderUri = folderUri,
      name = placed.name,
      partialName = placed.partialName,
      overwrite = plan.overwrite,
      validator = validator,
    )
  }

  private companion object {
    const val CHUNK_BYTES = 64 * 1024
  }
}
