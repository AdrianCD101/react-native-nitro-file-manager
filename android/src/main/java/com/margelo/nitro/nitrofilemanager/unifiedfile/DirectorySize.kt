package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

/** Recursive logical file-byte totals over any directory backend, including SAF and assets. */
internal object DirectorySize {
  private const val MAXIMUM = 9_007_199_254_740_991L

  /** Sum file lengths without materialising file contents or returning a partial total. [control] runs around each entry and counted chunk. */
  fun of(root: UnifiedFile, control: FileReadControl?): Double =
    sum(root, control) { file -> knownSize(file, control) ?: countedSize(file, control) }.toDouble()

  /**
   * A folder copy's progress total: the same walk, but null as soon as any file's size is
   * unknown, so it never reads file contents. A file gone since its folder was listed counts as
   * zero, so the copy, not the walk, decides what a vanished file means. A file whose metadata
   * cannot be read gives an unknown total for the same reason: the copy reads it again itself, and
   * a progress total must not fail a copy that would succeed without one (ADR 0035). A stop still
   * stops the walk.
   */
  fun knownTotal(root: UnifiedFile, control: FileReadControl?): Long? =
    sum(root, control) { file ->
      val metadata = try {
        file.fileMetadata(control) ?: return@sum 0L
      } catch (error: FileSystemException) {
        if (error.code == FileSystemErrorCode.CANCELLED) throw error
        return null
      }
      metadata.size?.takeIf { it >= 0 } ?: return null
    }

  private inline fun sum(root: UnifiedFile, control: FileReadControl?, size: (UnifiedFile) -> Long): Long {
    val pending = ArrayDeque<UnifiedFile>()
    pending.addLast(root)
    var total = 0L
    while (pending.isNotEmpty()) {
      for (child in pending.removeLast().list(control)) {
        if (child.isDirectory) pending.addLast(child.file) else total = adding(total, size(child.file))
      }
    }
    return total
  }

  /** A file's length as its backend reports it; cloud providers may omit it. */
  private fun knownSize(file: UnifiedFile, control: FileReadControl?): Long? {
    val metadata = file.fileMetadata(control)
      ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Calculate directory size: a file no longer exists")
    return metadata.size?.takeIf { it >= 0 }
  }

  /** Count bounded chunks instead of guessing zero for a file with no reported length. */
  private fun countedSize(file: UnifiedFile, control: FileReadControl?): Long {
    var counted = 0L
    file.forEachChunk(control) { chunk -> counted = adding(counted, chunk.remaining().toLong()) }
    return counted
  }

  /** Keep the result exactly representable by the public JavaScript number. */
  private fun adding(total: Long, bytes: Long): Long {
    if (bytes < 0 || bytes > MAXIMUM - total) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Calculate directory size: byte total exceeds the safe integer range")
    }
    return total + bytes
  }
}
