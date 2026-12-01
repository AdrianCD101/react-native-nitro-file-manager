package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal object SharingRequest {
  fun start(spec: HybridSharingOperationSpec, lifetime: SharingRuntimeLifetime, request: ShareRequest,
    onProgress: ((ShareProgress) -> Unit)?): Promise<ShareResult> {
    val operation = spec as? HybridSharingOperation
      ?: return Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a share operation from this library"))
    if (!operation.belongs(lifetime)) return Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The share operation belongs to another runtime"))
    val promise = try { operation.bind() } catch (error: Throwable) { return Promise.rejected(FileSystemException.convert(error)) }
    val backends: List<UnifiedFile>
    try {
      if (request.files.isEmpty()) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Share at least one file")
      backends = request.files.map { file ->
        val native = file.resolveFile() as? HybridFile
          ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected files created by this library")
        native.backend
      }
    } catch (error: Throwable) { operation.fail(error) {}; return promise }
    SharingDispatcher.io.launch { run(operation, backends, request.text, request.subject, onProgress) }
    return promise
  }

  /** Worker pipeline: reserve presentation, stage copies, present, persist retention. */
  private suspend fun run(operation: HybridSharingOperation, backends: List<UnifiedFile>,
    text: String?, subject: String?, onProgress: ((ShareProgress) -> Unit)?) {
    var store: SharingStore? = null
    var presented = false
    try {
      withContext(Dispatchers.Main.immediate) {
        operation.requireRunning()
        FileSystemPresentationGate.acquire(operation)
        SharingPresentationHost.require()
      }
      operation.requireRunning()
      val sources = backends.mapIndexed { index, backend ->
        operation.requireRunning()
        SharingSource(backend, index)
      }
      val batch = SharingStore.create(sources, operation)
      store = batch
      SharingTestSeams.pass(ShareHoldStage.BEFORE_FIRST_READ, batch.id)
      val progress = SharingProgressReporter(sources, onProgress)
      val uris = copyAttachments(sources, batch, operation, progress)
      batch.arm()
      SharingTestSeams.pass(ShareHoldStage.BEFORE_PRESENTATION, batch.id)
      operation.requireRunning()
      progress.emit(true)
      val intent = SharingIntent.create(uris, sources, text, subject)
      val session = SharingSession(operation, batch) { it.close() }
      val record = SharingPresentationRecord.share(intent, sources.map { it.name }, sources.map { it.mime }, text, subject)
      val date = withContext(Dispatchers.Main.immediate) { session.present(intent, record) }
      presented = true
      SharingTestSeams.presentationStarted(batch.id)
      val saved = try {
        SharingTestSeams.pass(ShareHoldStage.AFTER_PRESENTATION, batch.id)
        batch.presented(date)
        null
      } catch (error: Throwable) { FileSystemException.convert(error) }
      session.saved(saved)
    } catch (error: Throwable) {
      operation.fail(error) { if (!presented) store?.discard() }
    } finally {
      if (!presented) store?.close()
    }
  }

  /** Copies every source into the batch in input order and returns the provider URIs. */
  private fun copyAttachments(sources: List<SharingSource>, batch: SharingStore,
    operation: HybridSharingOperation, progress: SharingProgressReporter): List<Uri> =
    sources.mapIndexed { index, source ->
      operation.requireRunning()
      val destination = batch.destination(source.name, index, source.mime)
      SharingCopySink(destination, index).use { output ->
        source.backend.forEachChunk { bytes -> output.write(bytes, operation, progress) }
      }
      operation.requireRunning()
      progress.completedFile()
      SharingFileProvider.uriFor(destination)
    }
}
