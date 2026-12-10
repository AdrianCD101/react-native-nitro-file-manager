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

/** Follows the iOS conflict rules; kinds other than file and directory are skipped. */
internal object JavaFileRelocation {
  /** Parents resolve through symlinks so `/sdcard` cannot hide the source (ADR 0023). */
  fun checkHazards(source: String, destination: String, sourceIsDirectory: Boolean) {
    // As given first: resolving respells letter case, which can hide a match.
    checkPathsAsGiven(source, destination, sourceIsDirectory)
    checkPathsAsGiven(pathWithResolvedParents(source), pathWithResolvedParents(destination), sourceIsDirectory)
  }

  /** A rename skips [checkHazards]: resolving one shared parent cannot change the outcome. */
  private fun checkPathsAsGiven(source: String, destination: String, sourceIsDirectory: Boolean) {
    if (source == destination) RelocationHazard.SAME_ENTRY.reject()
    if (sourceIsDirectory && destination.startsWith("$source/")) RelocationHazard.DESTINATION_INSIDE_SOURCE.reject()
    if (source.startsWith("$destination/")) RelocationHazard.DESTINATION_CONTAINS_SOURCE.reject()
  }

  /** [File.getCanonicalPath] resolves a missing parent through its deepest existing folder. */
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

  fun copy(source: String, destination: String, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl? = null) {
    checkPathsAsGiven(source, destination, isDirectory)
    if (isDirectory) copyTree(source, destination, overwrite, control) else copyFile(source, destination, overwrite, control)
  }

  /** Across filesystems, removing the source cannot be stopped; replacing a tree is not atomic. */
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

  /** False, changing nothing, across filesystems. A full folder in the way clears after commit. */
  private fun renameWithinFilesystem(
    source: String,
    destination: String,
    device: Long,
    replacesTree: Boolean,
    control: MoveControl,
  ): Boolean {
    control.beforeRename()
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

  /** Null when it happened. The cross-volume test seam answers EXDEV. */
  private fun attemptRename(source: String, destination: String): ErrnoException? {
    if (MoveAcrossVolumesSeam.take()) return ErrnoException("rename", OsConstants.EXDEV)
    try {
      Os.rename(source, destination)
      return null
    } catch (error: ErrnoException) {
      return error
    }
  }

  /** Returns whether an existing directory must be replaced. */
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

  /** An existing file is left for the caller to replace. */
  private fun prepareDestination(destination: String, isDirectory: Boolean, overwrite: Boolean) {
    if (inspectDestination(destination, isDirectory, overwrite)) removeTree(destination)
  }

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
