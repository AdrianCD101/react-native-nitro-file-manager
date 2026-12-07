package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import android.provider.DocumentsContract
import android.util.Log
import com.margelo.nitro.nitrofilemanager.unifiedfile.EntryKind
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileCopyControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileReadControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

/** The "save to" workflow: validate the source, let the system create the document, then stream into it. */
internal object PickerExport {
  private const val DEFAULT_MIME_TYPE = "application/octet-stream"

  suspend fun export(operation: HybridPickerOperation, source: UnifiedFile, request: ExportFileRequest?, initial: PickerInitialLocation): HybridFileSpec? {
    val name = request?.suggestedName?.also(::requireUsableName) ?: source.basename
    PickerTestSeams.requestsStarted.incrementAndGet()
    try {
      if (source.existingKind() != EntryKind.FILE) {
        throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Expected a regular file")
      }
      val intent = PickerIntents.createDocument(source.mimeType ?: DEFAULT_MIME_TYPE, name, initial)
      val result = PickerActivityResults.launch(intent, operation) ?: return null
      // A late result after an abort is left untouched: after an overwrite it may be the user's own file.
      operation.requireRunning()
      val uri = result.data
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The export chooser returned no destination")
      if (uri.scheme != "content") {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The export chooser returned an unsupported document URI")
      }
      // Current-workflow access only; `Picker.persist` takes the persistable grant later, as for picks.
      PickerLiveAccess.remember(uri, result.flags)
      val destination = UnifiedFileResolver.resolve(uri.toString(), isDirectory = false)
      // From here an abort is reported only after this export has removed the destination (ADR 0021).
      operation.ownCleanup()
      try {
        operation.requireRunning()
        destination.writeFrom(source, copyControl(operation))
        // Reserve the result, as an import does before its rename: a later abort cannot undo the copy.
        operation.publish {}
      } catch (error: Throwable) {
        // Decided first, so an abort during the removal cannot replace a write error.
        val report = operation.decideFailure(error)
        // The system already created the document; a partial copy must not be left behind.
        deleteQuietly(uri)
        report?.invoke()
        throw error
      } finally {
        NativeLifetime.keepAlive(destination)
      }
      return HybridFile(destination)
    } finally {
      NativeLifetime.keepAlive(source)
      initial.keepAlive()
    }
  }

  /** Stops the copy at its next chunk once the export is aborted. */
  private fun copyControl(operation: HybridPickerOperation) =
    FileCopyControl(FileReadControl(operation::requireRunning, operation.cancellationSignal), afterChunk = {}, didCreate = {})

  private fun requireUsableName(name: String) {
    try { FileSystemEntryName.validate(name) } catch (_: FileSystemException) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "suggestedName must be a single filename without separators or control characters")
    }
  }

  private fun deleteQuietly(uri: Uri) {
    try {
      DocumentsContract.deleteDocument(ApplicationContext.application().contentResolver, uri)
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "The failed export destination could not be removed", error)
    }
  }
}
