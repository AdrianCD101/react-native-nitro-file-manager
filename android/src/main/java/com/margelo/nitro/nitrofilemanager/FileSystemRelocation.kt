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

/**
 * Destination resolution and the copy, move, and rename entry points shared by
 * `HybridFile` and `HybridDirectory`. The destination object is snapshotted on
 * the JS thread; resolution and I/O run on the dispatcher; a moved entry's
 * location is swapped only after the native operation succeeds.
 */
internal object FileSystemRelocation {
  /** Snapshot the destination object on the calling thread. Null for objects this library did not create. */
  fun target(of: HybridFileSystemEntrySpec): FileSystemRelocationTarget? = when (of) {
    is HybridDirectory -> FileSystemRelocationTarget(of.backend, isDirectory = true)
    is HybridFile -> FileSystemRelocationTarget(of.backend, isDirectory = false)
    else -> null
  }

  /**
   * An existing destination directory receives a child named after the source.
   * A missing Directory object is the exact destination for a directory source and
   * `notFound` for a file source. A File object is exact for a file source and
   * `isADirectory` for a directory source, regardless of what is on disk.
   *
   * A Directory destination taken as missing may be created but is never removed or replaced,
   * whatever `overwrite` says. An existing directory never resolves to itself, so replacing it
   * is never a correct result, while "missing" can be a wrong answer: a picked folder reads as
   * missing when its metadata query fails or returns no cursor, or when its parent's listing
   * leaves it out while it loads. With `overwrite`, that wrong answer would delete the folder and
   * everything in it. Without it, a folder that turns out to exist rejects `alreadyExists`, and
   * one that is really missing is written in place: there is no old content for ADR 0018's swap
   * to protect. The rule holds for every backend, `file://` included (ADR 0034).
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

  /**
   * A copy request's work, and the copy phase of a move that cannot rename. A folder copy
   * reporting progress first walks the source for its total; the walk stops between entries like
   * the copy does.
   */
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

  /** Checks the source as a tree copy does first, so a missing or wrong-kind source rejects with the copy's own code. */
  private fun treeTotal(source: UnifiedFile, control: FileReadControl): Long? {
    source.directoryMetadata()
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Source directory does not exist")
    return DirectorySize.knownTotal(source, control)
  }

  /**
   * A move that is one rename commits as it starts and reports nothing. Any other move copies as
   * [copy] does, commits once the copy is complete, then removes its source, which cannot be
   * stopped, and sends its final update. The location changes only on success.
   */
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
        reservesDestination = resolved.takenAsMissing,
      )
      source.moveTo(destination, isDirectory, overwrite, control)
      location.replace(destination)
    }
  }

  /**
   * Rename never overwrites. [newName] is validated as a single path component
   * before any I/O, inside the promise so an invalid name rejects rather than throws.
   */
  fun rename(location: FileSystemLocation, isDirectory: Boolean, newName: String): Promise<Unit> {
    val source = location.current
    return FileSystemDispatcher.async(retaining = source) {
      FileSystemEntryName.validate(newName)
      val destination = source.sibling(newName, isDirectory)
      ScopedHoldSeams.passRelocation(source, destination)
      // Not a request: nothing to check or commit. A rename in one folder needs the copy only
      // when the cross-volume test hook is armed.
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
