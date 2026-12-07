package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.os.OperationCanceledException
import android.system.Os
import android.util.Log
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import java.io.File
import java.io.InputStream

/** One request owns every output until an atomic rename publishes the whole batch. */
internal object PickerImport {
  suspend fun copy(
    sources: List<PickerSource>,
    resolver: ContentResolver,
    operation: HybridPickerOperation,
    onImportStart: ((Double) -> Unit)? = null,
  ): Array<HybridFileSpec> {
    if (sources.isEmpty()) return emptyArray()
    val paths = PickerCachePaths()
    val id = PickerStaging.reserve()
    val staging = File(paths.staging, id)
    var ownsStaging = false
    var published = false
    var released = false
    fun release() {
      if (released) return
      released = true
      // Once renamed, outputs belong to the caller. Cancellation can never delete them.
      if (ownsStaging && !published) {
        try { PickerTestSeams.cleanup { paths.cleanup(staging) } } catch (error: Throwable) {
          Log.w("NitroFileManager", "Abandoned picker staging will be retried", error)
        }
      }
      PickerStaging.finish(id)
    }
    try {
      PickerStaging.sweep(paths)
      PickerImportFolderSweep.sweep(paths)
      operation.requireRunning()
      // From here a cancellation is reported only after this staging is removed (ADR 0021).
      operation.ownCleanup()
      paths.directory(staging, exclusive = true)
      ownsStaging = true
      onImportStart?.invoke(sources.size.toDouble())
      PickerHoldSeams.pass(PickHoldStage.BEFORECOPY, id, operation)
      val destination = File(paths.published, id)
      val files = sources.mapIndexed { index, source ->
        operation.requireRunning()
        // Isolated per-selection folders preserve duplicate filenames without overwriting.
        val folder = paths.directory(File(staging, index.toString()))
        val output = File(folder, source.filename)
        paths.requireSafe(output)
        stream(source, output, resolver, operation)
        val finalFile = File(File(destination, index.toString()), source.filename)
        return@mapIndexed HybridFile(JavaFile.fromImport(FileUri.fromPath(finalFile.path, false), source.mimeType)) as HybridFileSpec
      }.toTypedArray()
      PickerHoldSeams.pass(PickHoldStage.BEFORECOMMIT, id, operation)
      operation.requireRunning()
      paths.requireSafe(staging)
      paths.requireSafe(destination)
      if (destination.exists()) throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "The import destination already exists")
      operation.publish { Os.rename(staging.path, destination.path) }
      published = true
      PickerHoldSeams.pass(PickHoldStage.AFTERCOMMIT, id)
      return files
    } catch (error: Throwable) {
      // Decided now, reported after cleanup, so the caller never sees this request's staging.
      val report = operation.decideFailure(error)
      // Failure is already terminal, so a hold timeout here changes only its status.
      if (ownsStaging && !published) runCatching { PickerHoldSeams.pass(PickHoldStage.BEFORECLEANUP, id) }
      release()
      report?.invoke()
      throw error
    } finally {
      release()
      sources.forEach { NativeLifetime.keepAlive(it.file) }
    }
  }

  private fun stream(source: PickerSource, output: File, resolver: ContentResolver, operation: HybridPickerOperation) {
    val input = open(source, resolver, operation)
    input.use {
      operation.requireRunning()
      PickerImportSink(output).use { sink ->
        val bytes = ByteArray(64 * 1024)
        while (true) {
          operation.requireRunning()
          val count = input.read(bytes)
          operation.requireRunning()
          if (count < 0) break
          if (count == 0) continue
          sink.write(bytes, count, operation)
        }
      }
    }
  }

  /**
   * Open the source with the operation's `CancellationSignal` ([PickerSourceOpen]). A cloud
   * provider can block here for the whole download; abort cancels the signal, the provider
   * abandons the open, and the request unwinds to its cleanup instead of waiting.
   */
  private fun open(source: PickerSource, resolver: ContentResolver, operation: HybridPickerOperation): InputStream {
    val descriptor = try {
      PickerSourceOpen.open(source.uri, resolver, operation.cancellationSignal)
    } catch (error: OperationCanceledException) {
      operation.requireRunning()
      throw FileSystemException(FileSystemErrorCode.CANCELLED, "The provider cancelled the open", error)
    } ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider returned no input stream")
    try {
      return descriptor.createInputStream()
    } catch (error: Throwable) {
      runCatching { descriptor.close() }
      throw error
    }
  }
}
