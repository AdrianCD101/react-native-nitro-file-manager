package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

/** A media library pick: always an import, all or none, like a copy-mode document pick (ADR-0043). */
internal object PickerMediaWorkflow {
  suspend fun files(
    operation: HybridPickerOperation,
    request: NitroFileManagerPickMediaRequest?,
    multiple: Boolean,
    onImportStart: (count: Double) -> Unit,
  ): Array<HybridFileSpec> {
    val selection = PickerMediaSelection(request, multiple)
    val context = ApplicationContext.application()
    val intent = selection.createIntent(context)
    PickerTestSeams.requestsStarted.incrementAndGet()
    val result = PickerActivityResults.launch(intent, operation, PickerTestSeams::takeScriptedMediaResult)
    operation.requireRunning()
    val uris = selection.parse(result)
    if (uris.isEmpty()) return emptyArray()
    if (uris.any { it.scheme != ContentResolver.SCHEME_CONTENT }) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The photo picker returned an unsupported URI")
    }
    // Picker URIs answer only display-name queries, which is all PickerSource asks of them.
    val files = uris.map { UnifiedFileResolver.resolve(it.toString(), false) }
    try {
      val resolver = context.contentResolver
      val sources = uris.zip(files) { uri, file ->
        operation.requireRunning()
        return@zip PickerSource.read(uri, file, resolver, selection.filters)
      }
      operation.requireRunning()
      onImportStart(sources.size.toDouble())
      return PickerImport.copy(sources, resolver, operation)
    } finally {
      files.forEach { NativeLifetime.keepAlive(it) }
    }
  }
}
