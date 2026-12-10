package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException

internal object DirectorySize {
  private const val MAXIMUM = 9_007_199_254_740_991L

  /** Never returns a partial total; a file with no reported length is counted in chunks. */
  fun of(root: UnifiedFile, control: FileReadControl?): Double =
    sum(root, control) { file -> knownSize(file, control) ?: countedSize(file, control) }.toDouble()

  /**
   * Null once any size is unknown, so it never reads contents. A gone file counts as zero and an
   * unreadable one gives null: a progress total must not fail a copy (ADR 0035).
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

  /** Cloud providers may omit the length. */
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
