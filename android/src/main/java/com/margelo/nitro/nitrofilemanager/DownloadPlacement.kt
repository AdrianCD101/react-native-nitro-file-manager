package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.ContentProviderFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleBackend
import com.margelo.nitro.nitrofilemanager.unifiedfile.MoveControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.SAFDocumentFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.util.UUID

/**
 * The partial file beside the destination is swapped in when complete (ADR-0018). A bare picked
 * document has no folder, so it is written in place, as `copy` does.
 */
internal class DownloadPlacement private constructor(
  val destination: UnifiedFile,
  val name: String,
  val partial: UnifiedFile,
  val partialName: String,
) {
  val inPlace: Boolean get() = partial === destination

  /** Once set, the partial file is never removed: an overwrite may have deleted the old file. */
  var committed = false
    private set

  fun open(continues: Boolean): FileHandleBackend {
    if (continues) return partial.openHandle(FileOpenMode.APPEND)
    if (inPlace || partial.fileMetadata() != null) return partial.openHandle(FileOpenMode.TRUNCATE)
    partial.createFile(overwrite = false, intermediates = false)
    return partial.openHandle(FileOpenMode.APPEND)
  }

  fun partialLength(): Long? = partial.fileMetadata()?.size

  fun install(overwrite: Boolean, operation: HybridTransferOperation) {
    if (inPlace) {
      commit(operation)
      return
    }
    val target = backendOf(destination) as? SAFDocumentFile
    val staged = backendOf(partial) as? SAFDocumentFile
    if (overwrite && target != null && staged != null && target.fileMetadata() != null) {
      replacePickedDocument(target, staged, operation)
      return
    }
    val control = MoveControl(
      beforeRename = operation::requireActive,
      commitRename = { commit(operation) },
      commitCompletedRename = {
        operation.commitCompleted()
        committed = true
      },
      copy = {
        commit(operation)
        partial.copyTo(destination, isDirectory = false, overwrite = overwrite)
      },
    )
    partial.moveTo(destination, isDirectory = false, overwrite = overwrite, control = control)
  }

  /** A bare document belongs to the caller and is never deleted. */
  fun discard() {
    if (!inPlace && !committed) partial.removeFile(idempotent = true)
  }

  private fun commit(operation: HybridTransferOperation) {
    operation.commit()
    committed = true
  }

  /**
   * A picked folder has no replacing rename. A provider that cannot rename or delete gets an
   * in-place overwrite instead.
   */
  private fun replacePickedDocument(target: SAFDocumentFile, staged: SAFDocumentFile, operation: HybridTransferOperation) {
    val canSwap = target.canInstallCopy(staged)
    commit(operation)
    if (canSwap) {
      target.installCopy(staged, isDirectory = false) {}
      return
    }
    partial.copyTo(destination, isDirectory = false, overwrite = true)
    partial.removeFile(idempotent = true)
  }

  companion object {
    const val PARTIAL_PREFIX = ".nfm-download-"

    fun beside(destination: UnifiedFile): DownloadPlacement {
      if (isBareDocument(destination)) return DownloadPlacement(destination, destination.basename, destination, "")
      val partialName = "$PARTIAL_PREFIX${UUID.randomUUID()}"
      return DownloadPlacement(destination, destination.basename, destination.sibling(partialName, isDirectory = false), partialName)
    }

    fun resumed(folder: UnifiedFile, data: DownloadResumeData) = DownloadPlacement(
      destination = folder.child(data.name, isDirectory = false),
      name = data.name,
      partial = folder.child(data.partialName, isDirectory = false),
      partialName = data.partialName,
    )

    /** Such as a document a single-file picker returned. */
    fun isBareDocument(file: UnifiedFile): Boolean = backendOf(file) is ContentProviderFile

    private fun backendOf(file: UnifiedFile): UnifiedFile = (file as? AccessLeasedFile)?.delegate ?: file
  }
}
