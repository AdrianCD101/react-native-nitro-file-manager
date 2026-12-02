package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.MoveAcrossVolumesSeam
import com.margelo.nitro.nitrofilemanager.MoveHoldStage
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.MODE_DIRECTORY
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.MODE_FILE
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.childNames
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.closing
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.copyContents
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.io
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.lstatOrNull
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.openRegular
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.removeTree
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.requireDirectory
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.requireRegular
import java.io.File
import java.io.IOException

/**
 * Copies and moves between two `file://` paths, with the iOS conflict rules. Only
 * regular files and directories are copied; other entry kinds inside a tree are
 * skipped, matching `Directory.list`. Destination resolution lives in
 * `FileSystemRelocation`; this object only sees already resolved paths.
 */
internal object JavaFileRelocation {
  /**
   * Reject a destination that is the source, lies inside it, or contains it, before anything is
   * written or removed. A destination holding the source would be replaced with the source still
   * inside it. Both sides' parent folders are resolved through symlinks first, so an alias such as
   * `/sdcard` cannot hide the source (ADR 0023). Leaf names compare as written, and the resolved
   * paths serve only this comparison.
   */
  fun checkHazards(source: String, destination: String, sourceIsDirectory: Boolean) {
    // As given first: resolving respells parents in the volume's own letter case, which can hide
    // a match the given paths show.
    checkPathsAsGiven(source, destination, sourceIsDirectory)
    checkPathsAsGiven(pathWithResolvedParents(source), pathWithResolvedParents(destination), sourceIsDirectory)
  }

  /**
   * The comparison behind [checkHazards], on paths as given. [copy] and [move] repeat it for
   * callers that do not run [checkHazards] first, such as a rename: it stays in one folder, so
   * resolving that shared parent could not change the outcome.
   */
  private fun checkPathsAsGiven(source: String, destination: String, sourceIsDirectory: Boolean) {
    if (source == destination) RelocationHazard.SAME_ENTRY.reject()
    if (sourceIsDirectory && destination.startsWith("$source/")) RelocationHazard.DESTINATION_INSIDE_SOURCE.reject()
    if (source.startsWith("$destination/")) RelocationHazard.DESTINATION_CONTAINS_SOURCE.reject()
  }

  /**
   * [path] with its parent folders resolved through symlinks and its last component as written.
   * A parent that does not exist yet resolves through its deepest existing folder, with the rest
   * appended as written: [File.getCanonicalPath] makes that walk, as the share cache relies on.
   */
  private fun pathWithResolvedParents(path: String): String {
    val entry = File(path)
    val parent = entry.parentFile ?: return path
    try {
      val resolved = parent.canonicalPath
      return if (resolved == "/") "/${entry.name}" else "$resolved/${entry.name}"
    } catch (error: IOException) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Resolve parent folder: ${error.message}", error)
    }
  }

  /** Copy a file or directory tree. [overwrite] replaces a same-kind destination; kind mismatches always reject. */
  fun copy(source: String, destination: String, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl? = null) {
    checkPathsAsGiven(source, destination, isDirectory)
    if (isDirectory) copyTree(source, destination, overwrite, control) else copyFile(source, destination, overwrite, control)
  }

  /**
   * Rename within one filesystem. Across filesystems, copy through [MoveControl.copy], then
   * remove the source, which cannot be stopped.
   * Replacing a file by rename is atomic; replacing a directory tree is not.
   */
  fun move(source: String, destination: String, isDirectory: Boolean, overwrite: Boolean, control: MoveControl) {
    checkPathsAsGiven(source, destination, isDirectory)
    val value = lstatOrNull(source, "Inspect source")
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Inspect source: no such file or directory")
    if (isDirectory) requireDirectory(value) else requireRegular(value)
    val replacesTree = inspectDestination(destination, isDirectory, overwrite)
    if (renameWithinFilesystem(source, destination, value.st_dev, replacesTree, control)) return
    control.copy()
    if (isDirectory) {
      removeTree(source) { control.pauseAt?.invoke(MoveHoldStage.DURING_SOURCE_REMOVAL) }
    } else {
      io("Remove source") { Os.remove(source) }
    }
  }

  /**
   * Renaming over a file or an empty folder is one step that either happens or changes nothing.
   * A folder that is not empty is cleared first, after the commit, as moves always have. Returns
   * false, having changed nothing, when the rename would cross filesystems.
   */
  private fun renameWithinFilesystem(
    source: String,
    destination: String,
    device: Long,
    replacesTree: Boolean,
    control: MoveControl,
  ): Boolean {
    control.pauseAt?.invoke(MoveHoldStage.BEFORE_RENAME)
    control.beforeRename()
    if (control.reservesDestination) return renameOntoReservation(source, destination, control)
    val failure = attemptRename(source, destination)
    if (failure == null) {
      control.pauseAt?.invoke(MoveHoldStage.AFTER_RENAME)
      control.commitCompletedRename()
      return true
    }
    if (failure.errno == OsConstants.EXDEV) return false
    if (!replacesTree || (failure.errno != OsConstants.ENOTEMPTY && failure.errno != OsConstants.EEXIST)) {
      throw FileSystemException.errno("Move entry", failure)
    }
    // The kernel refuses a rename across mounts before it checks the folder is empty; comparing
    // devices too means that refusal is never the only thing guarding the old tree.
    val parent = File(destination).parent ?: "/"
    if (io("Inspect destination folder") { Os.stat(parent) }.st_dev != device) return false
    control.pauseAt?.invoke(MoveHoldStage.BEFORE_DESTINATION_REMOVAL)
    control.commitRename()
    removeTree(destination) { control.pauseAt?.invoke(MoveHoldStage.DURING_DESTINATION_REMOVAL) }
    io("Move entry") { Os.rename(source, destination) }
    return true
  }

  /**
   * Renames onto an empty folder made for the move, so a folder that another writer made after the
   * destination check is never replaced (ADR 0034): the exclusive `mkdir` fails on it instead. A
   * writer that fills the reservation before the rename makes the rename fail, and what it wrote
   * stays. Returns false, with the reservation removed, when the rename would cross filesystems.
   */
  private fun renameOntoReservation(source: String, destination: String, control: MoveControl): Boolean {
    reserve(destination)
    val failure = attemptRename(source, destination)
    if (failure == null) {
      control.pauseAt?.invoke(MoveHoldStage.AFTER_RENAME)
      control.commitCompletedRename()
      return true
    }
    releaseReservation(destination)
    if (failure.errno == OsConstants.EXDEV) return false
    if (failure.errno == OsConstants.ENOTEMPTY || failure.errno == OsConstants.EEXIST) {
      throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Move entry: the destination directory was filled", failure)
    }
    throw FileSystemException.errno("Move entry", failure)
  }

  /** Makes the empty folder a move renames onto; an entry already there rejects as an existing destination does. */
  private fun reserve(destination: String) {
    try {
      Os.mkdir(destination, MODE_DIRECTORY)
    } catch (error: ErrnoException) {
      if (error.errno == OsConstants.EEXIST) {
        throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Destination directory already exists", error)
      }
      throw FileSystemException.errno("Reserve destination", error)
    }
  }

  /**
   * Removes the reservation only while it is an empty folder. `android.system.Os` has no `rmdir`,
   * and remove(3) on "name/" can only rmdir: unlink of a trailing-slash path fails with ENOTDIR for
   * a file, and rmdir refuses a folder another writer filled.
   */
  private fun releaseReservation(destination: String) {
    try {
      Os.remove("$destination/")
    } catch (_: ErrnoException) {
      // Kept: it holds another writer's entries, or it is gone or no longer a folder.
    }
  }

  /** One rename: null when it happened, or the error that refused it. The cross-volume test seam answers EXDEV. */
  private fun attemptRename(source: String, destination: String): ErrnoException? {
    if (MoveAcrossVolumesSeam.take()) return ErrnoException("rename", OsConstants.EXDEV)
    try {
      Os.rename(source, destination)
      return null
    } catch (error: ErrnoException) {
      return error
    }
  }

  /**
   * Inspect what already occupies the destination, changing nothing. Kind mismatches always
   * reject; a same-kind entry rejects unless [overwrite]. Returns whether an existing directory
   * occupies it and must be replaced.
   */
  private fun inspectDestination(destination: String, isDirectory: Boolean, overwrite: Boolean): Boolean {
    val value = lstatOrNull(destination, "Inspect destination") ?: return false
    if (OsConstants.S_ISDIR(value.st_mode)) {
      if (!isDirectory) throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Destination is a directory")
      if (!overwrite) throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Destination directory already exists")
      return true
    }
    if (isDirectory) throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "Destination is a file")
    if (!overwrite) throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Destination file already exists")
    return false
  }

  /** Applies [inspectDestination], then removes an existing directory tree; an existing file is left for the caller to replace. */
  private fun prepareDestination(destination: String, isDirectory: Boolean, overwrite: Boolean) {
    if (inspectDestination(destination, isDirectory, overwrite)) removeTree(destination)
  }

  /** Copy the regular file at [source] to [destination], replacing an existing file only when [overwrite]. */
  private fun copyFile(source: String, destination: String, overwrite: Boolean, control: FileCopyControl? = null) {
    control?.beforeStep()
    val from = openRegular(source, "Open file", OsConstants.O_RDONLY)
    closing(from) {
      control?.readControl?.onOpen?.invoke(io("Read file size") { Os.fstat(from).st_size })
      val existed = lstatOrNull(destination, "Inspect copy destination") != null
      val exclusive = if (overwrite) 0 else OsConstants.O_EXCL
      val to = openRegular(destination, "Create file", OsConstants.O_WRONLY or OsConstants.O_CREAT or exclusive, MODE_FILE)
      closing(to) {
        if (!existed) control?.didCreate?.invoke()
        // Never pass O_TRUNC to open: the descriptor must be confirmed regular first.
        if (overwrite) io("Truncate file") { Os.ftruncate(to, 0) }
        copyContents(from, to, control)
      }
    }
  }

  /**
   * Copy the directory at [source] and its subtree to [destination], which must
   * not exist unless [overwrite], in which case an existing directory tree there
   * is removed first.
   */
  private fun copyTree(source: String, destination: String, overwrite: Boolean, control: FileCopyControl? = null) {
    val value = lstatOrNull(source, "Inspect source")
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Inspect source: no such file or directory")
    requireDirectory(value)
    control?.beforeStep()
    prepareDestination(destination, isDirectory = true, overwrite)
    io("Create destination directory") { Os.mkdir(destination, MODE_DIRECTORY) }
    control?.didCreate?.invoke()
    copyChildren(source, destination, control)
  }

  /** Recursively copy every regular file and directory inside [from] into the existing, empty directory [to]. */
  private fun copyChildren(from: String, to: String, control: FileCopyControl?) {
    for (name in childNames(from)) {
      control?.beforeStep()
      copyChild("$from/$name", "$to/$name", control)
    }
  }

  private fun copyChild(child: String, target: String, control: FileCopyControl?) {
    val value = lstatOrNull(child, "Inspect child before copy") ?: return
    when {
      OsConstants.S_ISDIR(value.st_mode) -> {
        io("Create directory") { Os.mkdir(target, MODE_DIRECTORY) }
        copyChildren(child, target, control)
      }
      OsConstants.S_ISREG(value.st_mode) -> copyFile(child, target, overwrite = false, control)
    }
  }
}
