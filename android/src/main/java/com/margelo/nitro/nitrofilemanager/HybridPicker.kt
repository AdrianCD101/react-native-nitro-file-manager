package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile

/** Private operation objects own cancellation/settlement; this root only starts workflows. */
@Keep
@DoNotStrip
class HybridPicker : HybridPickerSpec() {
  init {
    PickerRuntimeOperations.contextChanged()
    PickerAccessRegistry.scheduleRecovery()
  }

  override fun createOperation(): HybridPickerOperationSpec = HybridPickerOperation()

  override fun pickFile(
    operation: HybridPickerOperationSpec,
    request: PickFileRequest?,
    onImportStart: ((count: Double) -> Unit)?,
  ): Promise<HybridFileSpec?> = files(operation, request, multiple = false, onImportStart) { it.firstOrNull() }

  override fun pickFiles(
    operation: HybridPickerOperationSpec,
    request: PickFileRequest?,
    onImportStart: ((count: Double) -> Unit)?,
  ): Promise<Array<HybridFileSpec>> = files(operation, request, multiple = true, onImportStart) { it }

  override fun pickMediaFile(
    operation: HybridPickerOperationSpec,
    request: NitroFileManagerPickMediaRequest?,
    onImportStart: (count: Double) -> Unit,
  ): Promise<HybridFileSpec?> =
    pick(operation) { PickerMediaWorkflow.files(it, request, multiple = false, onImportStart).firstOrNull() }

  override fun pickMediaFiles(
    operation: HybridPickerOperationSpec,
    request: NitroFileManagerPickMediaRequest?,
    onImportStart: (count: Double) -> Unit,
  ): Promise<Array<HybridFileSpec>> =
    pick(operation) { PickerMediaWorkflow.files(it, request, multiple = true, onImportStart) }

  override fun pickDirectory(operation: HybridPickerOperationSpec, request: PickDirectoryRequest?): Promise<HybridDirectorySpec?> {
    val initial = PickerInitialLocation(request?.initialDirectory?.resolve())
    return pick(operation) { PickerWorkflow.directory(it, initial) }
  }

  override fun exportFile(operation: HybridPickerOperationSpec, file: EntryReference, request: ExportFileRequest?): Promise<HybridFileSpec?> {
    val source = (file.resolveFile() as? HybridFile)?.backend
      ?: return Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a File created by this library"))
    val initial = PickerInitialLocation(request?.initialDirectory?.resolve())
    return pick(operation) { PickerExport.export(it, source, request, initial) }
  }

  override fun persist(entry: EntryReference): Promise<String> {
    val target = FileSystemRelocation.target(entry.resolve())
    // The target is a holder of its own for this call; end it with the call, not at collection.
    return saved {
      try {
        PickerAccessRegistry.persist(target)
      } finally {
        (target?.file as? AccessLeasedFile)?.release()
      }
    }
  }

  override fun restore(token: String): Promise<HybridFileSystemEntrySpec> = saved { PickerAccessRegistry.restore(token) }
  override fun listRegistrations(): Promise<Array<PickerRegistration>> = saved { PickerAccessRegistry.listRegistrations() }
  override fun forget(token: String): Promise<Unit> = saved { PickerAccessRegistry.forget(token) }

  private fun <T> files(
    operation: HybridPickerOperationSpec,
    request: PickFileRequest?,
    multiple: Boolean,
    onImportStart: ((Double) -> Unit)?,
    project: (Array<HybridFileSpec>) -> T,
  ): Promise<T> {
    val initial = PickerInitialLocation(request?.initialDirectory?.resolve())
    return pick(operation) { project(PickerWorkflow.files(it, request, multiple, initial, onImportStart)) }
  }

  private fun <T> pick(operation: HybridPickerOperationSpec, work: suspend (HybridPickerOperation) -> T): Promise<T> {
    val native = operation as? HybridPickerOperation
      ?: return Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The picker operation must come from this library"))
    return native.start { work(native) }
  }

  private fun <T> saved(work: suspend () -> T): Promise<T> = Promise.async(PickerDispatcher.io) {
    try { work() } catch (error: Throwable) { throw FileSystemException.convert(error) }
  }
}
