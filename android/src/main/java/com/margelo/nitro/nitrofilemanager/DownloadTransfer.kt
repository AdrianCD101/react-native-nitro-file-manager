package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleBackend
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer

/**
 * One download, run to its end on [NetworkHttpClient.scope]. The body goes to a partial file
 * beside the destination. Once the body is complete the operation commits and the partial file is
 * swapped in, so an abort after that is too late. A stopped or failed download removes its
 * partial file before it rejects, unless it is resumable: then it keeps the file and records
 * resume data on the operation.
 */
internal class DownloadTransfer(
  private val operation: HybridTransferOperation,
  private val plan: DownloadPlan,
  private val holds: TransferHolds,
  private val progress: TransferProgressReporter?,
  /** Told where the body goes and which reply it comes from, before its first byte is written. */
  private val onPlaced: ((DownloadResumeData) -> Unit)? = null,
) {
  private val resumed = plan.target as? DownloadTarget.Resumed
  /** Known from the start when resumed, otherwise once the reply has named the file. */
  private var placement: DownloadPlacement? = resumed?.let { DownloadPlacement.resumed(it.folder, it.data) }
  /** The validator of the reply the partial file holds. */
  private var validator: String? = resumed?.data?.validator

  /** True once the install passed its point of no return; a failure after that kept the complete file. */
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
    val offset = resumeOffset()
    val placed = TransferCalls.execute(request(offset), operation).use { response -> receive(response, offset) }
    placed.install(plan.overwrite, operation)
    holds.beforeSettle()
    progress?.finish()
    return HybridFile(placed.destination)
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

  /** The partial file's length when a resume can ask for the rest; 0 to start over. */
  private fun resumeOffset(): Long {
    val placed = placement ?: return 0
    if (validator == null) return 0
    return placed.partialLength() ?: 0
  }

  private fun request(offset: Long): Request {
    val builder = TransferRequests.builder(plan.url, plan.headers)
    // Byte offsets must count the file itself, not a compressed encoding of it.
    if (plan.headers.keys.none { it.equals("Accept-Encoding", ignoreCase = true) }) {
      builder.header("Accept-Encoding", "identity")
    }
    val validator = validator
    if (offset > 0 && validator != null) {
      builder.header("Range", "bytes=$offset-").header("If-Range", validator)
    }
    return builder.get().build()
  }

  /** Writes the reply's body to the partial file and returns where it is. */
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

  /**
   * The error to reject with, after cleanup: `cancelled` when a cancel won. A resumable download
   * keeps its partial file and records resume data; any other removes it first, unless the install
   * had already committed, when the partial file is kept and named in the error.
   */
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

  /** Names the kept partial file in [failure], unless the install already named where it is. */
  private fun retained(failure: FileSystemException, placed: DownloadPlacement): FileSystemException {
    if (failure.detail.contains("retained as")) return failure
    return FileSystemException(failure.code, "${failure.detail}; completed download retained as '${placed.partialName}'", failure)
  }

  /** Records resume data for a partial file that is still there. */
  private fun keep(placed: DownloadPlacement) {
    val exists = try {
      placed.partialLength() != null
    } catch (_: Throwable) {
      false
    }
    if (!exists) return
    resumeData(placed)?.let { operation.recordResumeData(it.encoded()) }
  }

  /** What a later request needs to continue into [placed]; null when the destination has no folder. */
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
