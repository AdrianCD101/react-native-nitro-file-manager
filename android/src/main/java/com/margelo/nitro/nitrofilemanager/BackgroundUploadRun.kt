package com.margelo.nitro.nitrofilemanager

import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import kotlinx.coroutines.CompletableDeferred
import okhttp3.Headers
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.IOException

/**
 * One execution of a background upload's job: the snapshot when the process that began it died
 * before it was complete, then attempts that each send the snapshot from its first byte, until the upload has an outcome,
 * the device goes offline, or the system stops the job. Any reply ends the upload. A connection
 * failure is judged by progress (ADR-0036): another attempt follows only one that sent more
 * bytes than every attempt before it, and otherwise the upload ends `networkError`.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal class BackgroundUploadRun(
  private val upload: BackgroundUpload,
  private val job: BackgroundUploadJob,
) {
  /** Completed when this execution has stopped touching the upload. */
  val finished = CompletableDeferred<Unit>()

  /** The source file's name for the notification, once the snapshot has it. */
  @Volatile private var fileName: String? = null

  /** The most body bytes a failed attempt sent, as stored. */
  private var mostSent = 0L

  /** Ends this execution the way the system does, leaving the record active. */
  fun stopFromOutside() = job.stop()

  /** Runs on a transfer thread until the execution ends. */
  fun execute() {
    upload.arbiter.allowCalls()
    job.onStop { upload.arbiter.interruptCalls() }
    try {
      steps()
    } catch (error: Throwable) {
      // Only record work can throw here; the upload stays active and the system tries again.
      Log.w("NitroFileManager", "Background upload run failed", error)
      job.finish(reschedule = true)
    } finally {
      BackgroundUploads.runEnded(upload, this)
      finished.complete(Unit)
    }
  }

  private fun steps() {
    val found = BackgroundUploads.activeRecord(upload.id)
    if (found == null) {
      job.finish(reschedule = false)
      return
    }
    fileName = found.fileName
    mostSent = found.mostSent
    val record = if (found.snapshotSize != null) found else snapshot(found)
    if (record == null) return
    while (!job.isStopped) {
      when (val step = attempt(record)) {
        BackgroundUploadStep.AGAIN -> continue
        else -> {
          end(step)
          return
        }
      }
    }
  }

  /** Writes the snapshot and returns the record that has it, or null once this execution ended. */
  private fun snapshot(record: StoredBackgroundUpload): StoredBackgroundUpload? {
    try {
      val source = BackgroundUploads.sourceOf(upload, record)
      val written = BackgroundUploadSnapshot.write(record, source, ::requireRunning)
      fileName = written.fileName
      if (!BackgroundUploads.snapshotted(upload, written)) {
        // The upload ended meanwhile, and its snapshot is deleted.
        job.finish(reschedule = false)
        return null
      }
      return written
    } catch (error: Throwable) {
      end(afterFailure(FileSystemException.convert(error), sent = null))
      return null
    }
  }

  /** Sends the snapshot once, from its first byte. */
  private fun attempt(record: StoredBackgroundUpload): BackgroundUploadStep {
    if (!job.isOnline(record.allowMetered)) return BackgroundUploadStep.WAIT
    // The last count JS was given; the progress throttle can hold back the attempt's last count.
    var reported = 0L
    val progress = TransferProgressReporter { update ->
      reported = update.bytesDone.toLong()
      report(update)
    }
    progress.start(0, record.snapshotSize)
    // The first update of every attempt: nothing of this attempt is sent yet.
    progress.update(0)
    try {
      FirstStepHoldSeam.backgroundUploadChunk.take()?.park()
    } catch (error: FileSystemException) {
      return afterFailure(error, sent = null)
    }
    if (isCancelled()) {
      BackgroundUploads.cancelled(upload)
      return BackgroundUploadStep.ENDED
    }
    val snapshot = BackgroundUploadStore.snapshotFile(record)
    if (!snapshot.isFile) {
      return afterFailure(FileSystemException(FileSystemErrorCode.IO_ERROR, "The upload's snapshot is missing"), sent = null)
    }
    var sent = 0L
    val body = CountingRequestBody(snapshot.asRequestBody(record.bodyContentType?.toMediaTypeOrNull())) { count ->
      sent = count
      progress.update(count)
    }
    // Only the call is judged as a connection: nothing after a reply may send the body again.
    val reply = try {
      val request = TransferRequests.builder(TransferRequests.url(record.url), record.headers).method(record.method, body).build()
      val call = BackgroundUploadHttp.client.newCall(request)
      upload.arbiter.onCancel { call.cancel() }
      call.execute().use { response -> response.code to lowercased(response.headers) }
    } catch (error: IOException) {
      val failure = FileSystemException(FileSystemErrorCode.NETWORK_ERROR, error.message ?: "The connection failed", error)
      return giveHeldCount(afterFailure(failure, sent), sent, reported, record)
    } catch (error: FileSystemException) {
      return giveHeldCount(afterFailure(error, sent), sent, reported, record)
    }
    replied(reply.first, reply.second, progress)
    return BackgroundUploadStep.ENDED
  }

  /**
   * Gives JS an attempt's last count when the progress throttle held it back and another attempt
   * follows, now or in a later execution, so progress visibly falls back to zero.
   */
  private fun giveHeldCount(
    step: BackgroundUploadStep,
    sent: Long,
    reported: Long,
    record: StoredBackgroundUpload,
  ): BackgroundUploadStep {
    if (step != BackgroundUploadStep.ENDED && sent > reported) {
      report(ByteProgress(sent.toDouble(), record.snapshotSize?.toDouble()))
    }
    return step
  }

  /** A reply ends the upload whatever its status, and wins over a cancel that arrived meanwhile. */
  private fun replied(status: Int, headers: Map<String, String>, progress: TransferProgressReporter) {
    upload.arbiter.commitCompleted()
    try {
      FirstStepHoldSeam.backgroundUploadSettle.take()?.park()
    } catch (_: FileSystemException) {
      // The hold timed out; the reply arrived regardless.
    }
    progress.finish()
    BackgroundUploads.completed(upload, status, headers)
  }

  /**
   * Decides what a failure means. A cancel wins over a stop: its cleanup must still run. [sent]
   * is the body bytes of a failed attempt, and null for a failure outside an attempt.
   */
  private fun afterFailure(error: FileSystemException, sent: Long?): BackgroundUploadStep {
    if (isCancelled()) {
      BackgroundUploads.cancelled(upload)
      return BackgroundUploadStep.ENDED
    }
    if (job.isStopped) return BackgroundUploadStep.STOPPED
    if (sent != null && error.code == FileSystemErrorCode.NETWORK_ERROR) {
      val record = BackgroundUploads.activeRecord(upload.id)
      if (record != null && !job.isOnline(record.allowMetered)) return BackgroundUploadStep.WAIT
      if (sent > mostSent) {
        mostSent = sent
        BackgroundUploads.recordMostSent(upload.id, sent)
        return BackgroundUploadStep.AGAIN
      }
    }
    BackgroundUploads.failed(upload, error)
    return BackgroundUploadStep.ENDED
  }

  /** Tells the system how this execution ended. */
  private fun end(step: BackgroundUploadStep) {
    when (step) {
      BackgroundUploadStep.WAIT -> job.finish(reschedule = true)
      BackgroundUploadStep.ENDED -> job.finish(reschedule = false)
      BackgroundUploadStep.AGAIN, BackgroundUploadStep.STOPPED -> Unit
    }
  }

  /** Runs before each chunk of the snapshot: a cancel or a stopped job ends the copy. */
  private fun requireRunning() {
    upload.arbiter.requireActive()
    if (job.isStopped) throw FileSystemException(FileSystemErrorCode.CANCELLED, "The system stopped the upload's job")
  }

  private fun isCancelled(): Boolean = try {
    upload.arbiter.requireActive()
    false
  } catch (_: FileSystemException) {
    true
  }

  private fun report(update: ByteProgress) {
    BackgroundUploads.broadcast(upload, update)
    job.show(fileName, update)
  }

  /** Lowercase names; a repeated header's values joined with `, `, as `upload` gives them. */
  private fun lowercased(headers: Headers): Map<String, String> =
    headers.names().associate { name -> name.lowercase() to headers.values(name).joinToString(", ") }
}
