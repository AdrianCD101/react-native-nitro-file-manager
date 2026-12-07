package com.margelo.nitro.nitrofilemanager

import android.net.Uri

internal object PickerWorkflow {
  suspend fun files(
    operation: HybridPickerOperation,
    request: PickFileRequest?,
    multiple: Boolean,
    initial: PickerInitialLocation,
    onImportStart: ((Double) -> Unit)? = null,
  ): Array<HybridFileSpec> {
    val types = PickerMimeType.validate(request?.types)
    val intent = PickerIntents.openDocument(types, initial, multiple)
    PickerTestSeams.requestsStarted.incrementAndGet()
    val resolver = ApplicationContext.application().contentResolver
    val result = PickerActivityResults.launch(intent, operation)
    operation.requireRunning()
    val files = PickerSelection.entries(result, directory = false)
    try {
      if (!multiple && files.size > 1) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The provider returned multiple files for a single-file request")
      // Validate the entire batch before opening any destination or copying any source.
      val sources = files.map { file ->
        operation.requireRunning()
        return@map PickerSource.read(Uri.parse(file.uri), file, resolver, types)
      }
      operation.requireRunning()
      if (request?.mode != PickMode.OPEN) return PickerImport.copy(sources, resolver, operation, onImportStart)
      files.forEach { file ->
        operation.requireRunning()
        PickerEntryValidation.requireExists(file, false, resolver, operation.cancellationSignal)
      }
      return files.map { HybridFile(it) as HybridFileSpec }.toTypedArray()
    } finally {
      files.forEach { NativeLifetime.keepAlive(it) }
      initial.keepAlive()
    }
  }

  suspend fun directory(operation: HybridPickerOperation, initial: PickerInitialLocation): HybridDirectorySpec? {
    val intent = PickerIntents.openTree(initial)
    PickerTestSeams.requestsStarted.incrementAndGet()
    val result = PickerActivityResults.launch(intent, operation)
    operation.requireRunning()
    val files = PickerSelection.entries(result, directory = true)
    try {
      if (files.size > 1) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The provider returned multiple directories")
      val file = files.firstOrNull() ?: return null
      PickerEntryValidation.requireExists(file, true, ApplicationContext.application().contentResolver)
      operation.requireRunning()
      return HybridDirectory(file)
    } finally {
      files.forEach { NativeLifetime.keepAlive(it) }
      initial.keepAlive()
    }
  }
}
