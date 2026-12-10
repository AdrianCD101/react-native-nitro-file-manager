package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.DirectorySize
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileReadControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.MoveControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.RelocationHazards
import com.margelo.nitro.nitrofilemanager.unifiedfile.SAFDocumentFile

/** Snapshots the destination on the JS thread; a moved location changes only on success. */
internal object FileSystemRelocation {
  /** Runs on the calling thread; null for objects this library did not create. */
  fun target(of: HybridFileSystemEntrySpec): FileSystemRelocationTarget? = when (of) {
    is HybridDirectory -> FileSystemRelocationTarget(of.backend, isDirectory = true)
    is HybridFile -> FileSystemRelocationTarget(of.backend, isDirectory = false)
    else -> null
  }

  /**
   * A Directory taken as missing is never replaced, whatever `overwrite` says: a picked folder can
   * read as missing by mistake, and replacing it would delete its contents (ADR 0018, ADR 0034).
   */
  fun resolve(
    source: UnifiedFile,
    sourceIsDirectory: Boolean,
    target: FileSystemRelocationTarget?,
  ): FileSystemRelocationDestination {
    if (target == null) {
      throw FileSystemException(
        FileSystemErrorCode.INVALID_ARGUMENT,
        "Destination must be a File or Directory from this library",
      )
    }
    if (!target.isDirectory) {
      if (sourceIsDirectory) {
        throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "A directory cannot be relocated to a file destination")
      }
      return FileSystemRelocationDestination(target.file, takenAsMissing = false)
    }
    if (target.file.directoryMetadata() != null) {
      return FileSystemRelocationDestination(target.file.child(source.basename, sourceIsDirectory), takenAsMissing = false)
    }
    if (!sourceIsDirectory) {
      throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Destination directory does not exist")
    }
    return FileSystemRelocationDestination(target.file, takenAsMissing = true)
  }

  fun copy(
    source: UnifiedFile,
    isDirectory: Boolean,
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> {
    val target = target(to)
    val requestedOverwrite = options?.overwrite ?: false
    val cleanup = CopyCleanup(isDirectory)
    return FileRequest.run(operation, retaining = source, onProgress = onProgress, onFailure = cleanup::removingCopy) { steps ->
      val resolved = resolve(source, isDirectory, target)
      val destination = resolved.file
      ScopedHoldSeams.passRelocation(source, destination)
      RelocationHazards.check(source, destination, isDirectory, steps.readControlWithoutSize)
      copyInto(source, destination, isDirectory, resolved.overwrite(requestedOverwrite), steps, cleanup)
    }
  }

  private fun copyInto(
    source: UnifiedFile,
    destination: UnifiedFile,
    isDirectory: Boolean,
    overwrite: Boolean,
    steps: RequestSteps,
    cleanup: CopyCleanup,
  ) {
    if (isDirectory) steps.measureTree { treeTotal(source, steps.readControlWithoutSize) }
    if (overwrite && destination is JavaFile) {
      CopyReplacement.copy(source, destination, isDirectory, steps, cleanup)
      return
    }
    val backend = (destination as? AccessLeasedFile)?.delegate ?: destination
    if (overwrite && backend is SAFDocumentFile) {
      PickedCopyReplacement.copy(source, backend, isDirectory, steps, cleanup)
      return
    }
    cleanup.setDestination(destination)
    source.copyTo(destination, isDirectory, overwrite, steps.copyControl(isDirectory, cleanup::didCreate))
  }

  /** Checked first so a missing source rejects with the copy's own code. */
  private fun treeTotal(source: UnifiedFile, control: FileReadControl): Long? {
    source.directoryMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Source directory does not exist")
    return DirectorySize.knownTotal(source, control)
  }

  /** A rename commits at once and reports nothing; removing a copied source cannot be stopped. */
  fun move(
    location: FileSystemLocation,
    isDirectory: Boolean,
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> {
    val source = location.current
    val target = target(to)
    val requestedOverwrite = options?.overwrite ?: false
    val cleanup = CopyCleanup(isDirectory)
    return FileRequest.run(operation, retaining = source, onProgress = onProgress, onFailure = cleanup::removingCopy) { steps ->
      val resolved = resolve(source, isDirectory, target)
      val destination = resolved.file
      val overwrite = resolved.overwrite(requestedOverwrite)
      ScopedHoldSeams.passRelocation(source, destination)
      RelocationHazards.check(source, destination, isDirectory, steps.readControlWithoutSize)
      val control = MoveControl(
        beforeRename = steps.readControl.beforeRead,
        commitRename = steps::commitRename,
        commitCompletedRename = steps::commitCompletedRename,
        copy = {
          copyInto(source, destination, isDirectory, overwrite, steps, cleanup)
          steps.commit()
          cleanup.disarm()
        },
        pauseAt = { stage -> FirstStepHoldSeam.move(stage).pauseIfArmed() },
      )
      source.moveTo(destination, isDirectory, overwrite, control)
      location.replace(destination)
    }
  }

  /** Validates [newName] inside the promise so an invalid name rejects rather than throws. */
  fun rename(location: FileSystemLocation, isDirectory: Boolean, newName: String): Promise<Unit> {
    val source = location.current
    return FileSystemDispatcher.async(retaining = source) {
      FileSystemEntryName.validate(newName)
      val destination = source.sibling(newName, isDirectory)
      ScopedHoldSeams.passRelocation(source, destination)
      // The copy runs only when the cross-volume test hook is armed.
      val control = MoveControl(
        beforeRename = {},
        commitRename = {},
        commitCompletedRename = {},
        copy = { source.copyTo(destination, isDirectory, overwrite = false) },
      )
      source.moveTo(destination, isDirectory, overwrite = false, control)
      location.replace(destination)
    }
  }
}
