package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.ContentProviderFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileHandleBackend
import com.margelo.nitro.nitrofilemanager.unifiedfile.MoveControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.SAFDocumentFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.util.UUID

/**
 * A download's destination and the partial file beside it in the same folder, which receives the
 * body and is swapped in when complete (ADR-0018). A bare picked document has no folder, so it is
 * written in place, as `copy` does; [partial] is then the destination itself.
 */
internal class DownloadPlacement private constructor(
  val destination: UnifiedFile,
  /** The destination's name in its folder. */
  val name: String,
  val partial: UnifiedFile,
  val partialName: String,
) {
  val inPlace: Boolean get() = partial === destination

  /**
   * True once [install] has passed the point of no return. A failure after that never removes the
   * partial file: an overwrite may already have deleted the old file, so it is the only copy left.
   */
  var committed = false
    private set

  /** Opens the partial file for the body: appended to when [continues], else emptied or created. */
  fun open(continues: Boolean): FileHandleBackend {
    if (continues) return partial.openHandle(FileOpenMode.APPEND)
    if (inPlace || partial.fileMetadata() != null) return partial.openHandle(FileOpenMode.TRUNCATE)
    partial.createFile(overwrite = false, intermediates = false)
    return partial.openHandle(FileOpenMode.APPEND)
  }

  /** The partial file's length, or null when it is gone. */
  fun partialLength(): Long? = partial.fileMetadata()?.size

  /** Swaps the complete partial file in. [operation] commits at the point of no return. */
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

  /** Deletes the partial file of a download that keeps nothing. A bare document belongs to the caller. */
  fun discard() {
    if (!inPlace && !committed) partial.removeFile(idempotent = true)
  }

  private fun commit(operation: HybridTransferOperation) {
    operation.commit()
    committed = true
  }

  /**
   * A picked folder has no replacing rename: the old document is deleted and the partial one
   * renamed. A provider that cannot rename or delete gets the old in-place overwrite instead.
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
    /** The name prefix of every partial file. */
    const val PARTIAL_PREFIX = ".nfm-download-"

    /** A new partial file beside [destination], or the destination itself for a bare picked document. */
    fun beside(destination: UnifiedFile): DownloadPlacement {
      if (isBareDocument(destination)) return DownloadPlacement(destination, destination.basename, destination, "")
      val partialName = "$PARTIAL_PREFIX${UUID.randomUUID()}"
      return DownloadPlacement(destination, destination.basename, destination.sibling(partialName, isDirectory = false), partialName)
    }

    /** The destination and partial file a resumable download recorded. */
    fun resumed(folder: UnifiedFile, data: DownloadResumeData) = DownloadPlacement(
      destination = folder.child(data.name, isDirectory = false),
      name = data.name,
      partial = folder.child(data.partialName, isDirectory = false),
      partialName = data.partialName,
    )

    /** A picked document reached without its folder, such as one a single-file picker returned. */
    fun isBareDocument(file: UnifiedFile): Boolean = backendOf(file) is ContentProviderFile

    private fun backendOf(file: UnifiedFile): UnifiedFile = (file as? AccessLeasedFile)?.delegate ?: file
  }
}
