package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.os.Build
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.system.StructStat
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.io.File
import java.io.FileDescriptor
import java.io.InterruptedIOException
import java.nio.ByteBuffer

/**
 * Path- and descriptor-level primitives shared by the `file://` backend and its
 * relocation I/O. Every libc failure maps through errno; `EINTR` is retried.
 */
internal object JavaFileIO {
  /** `0o666`: the usual file mode before umask. Kotlin has no octal literals. */
  const val MODE_FILE = 0x1B6

  /** `0o777`: the usual directory mode before umask. */
  const val MODE_DIRECTORY = 0x1FF

  /** Read size for streaming, matching the iOS implementation. */
  const val CHUNK_SIZE = 64 * 1024

  /** Retry on `EINTR`; map every other libc failure and an interrupted read or write. */
  inline fun <T> io(operation: String, call: () -> T): T {
    while (true) {
      try {
        return call()
      } catch (error: ErrnoException) {
        if (error.errno == OsConstants.EINTR) continue
        throw FileSystemException.errno(operation, error)
      } catch (error: InterruptedIOException) {
        throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: interrupted", error)
      }
    }
  }

  /** Run [operation], then close. A failure inside still closes but wins over any close error. */
  inline fun <T> closing(descriptor: FileDescriptor, operation: () -> T): T {
    val result = try {
      operation()
    } catch (error: Throwable) {
      runCatching { Os.close(descriptor) }
      throw error
    }
    // Some filesystems surface write errors at close; report them after a successful operation.
    io("Close file") { Os.close(descriptor) }
    return result
  }

  fun fstat(descriptor: FileDescriptor): StructStat = io("Inspect open file") { Os.fstat(descriptor) }

  /** `lstat` the entry at [path], or null when nothing exists there. */
  fun lstatOrNull(path: String, operation: String): StructStat? = try {
    Os.lstat(path)
  } catch (error: ErrnoException) {
    if (error.errno == OsConstants.ENOENT) null else throw FileSystemException.errno(operation, error)
  }

  /**
   * Open the entry at [path] as a regular file. The kind is checked with `lstat`
   * first so a directory or symlink fails with its own code, then again on the
   * open descriptor so the check holds for what was actually opened.
   */
  fun openRegular(path: String, operation: String, flags: Int, mode: Int = 0): FileDescriptor {
    lstatOrNull(path, "Check file type")?.let { requireRegular(it) }
    val descriptor = io(operation) {
      Os.open(path, flags or OsConstants.O_CLOEXEC or OsConstants.O_NOFOLLOW, mode)
    }
    try {
      requireRegular(fstat(descriptor))
    } catch (error: Throwable) {
      runCatching { Os.close(descriptor) }
      throw error
    }
    return descriptor
  }

  /**
   * Names inside the directory at [directory], excluding `.` and `..`. The
   * directory is opened with `O_NOFOLLOW` and checked with `fstat` first so a
   * missing entry, a symlink, or a file fails with its own code (`OsConstants`
   * has no public `O_DIRECTORY`); `java.io.File.list` only returns null and
   * `android.system.Os` has no `opendir`.
   */
  fun childNames(directory: String): Array<String> {
    val descriptor = io("Open directory") {
      Os.open(directory, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC, 0)
    }
    closing(descriptor) { requireDirectory(fstat(descriptor)) }
    return File(directory).list()
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Read directory: cannot enumerate entries")
  }

  /** Share no-follow classification and vanished-child handling between both listing paths; [control] runs around every name. */
  fun <T> mapChildren(directory: String, control: FileReadControl?, transform: (String, StructStat) -> T): List<T> {
    val names = childNames(directory)
    val result = ArrayList<T>(names.size)
    for (name in names) {
      control?.beforeRead?.invoke()
      val value = lstatOrNull("$directory/$name", "Read child metadata")
      if (value != null && (OsConstants.S_ISDIR(value.st_mode) || OsConstants.S_ISREG(value.st_mode))) {
        result.add(transform(name, value))
      }
      control?.afterEntry?.invoke()
    }
    return result
  }

  /** Remove [directory] and its whole subtree. Children that vanish mid-walk are ignored. */
  fun removeTree(directory: String, afterFirstChildRemoved: (() -> Unit)? = null) {
    var onFirstRemoval = afterFirstChildRemoved
    for (name in childNames(directory)) {
      val child = "$directory/$name"
      val value = try {
        Os.lstat(child)
      } catch (error: ErrnoException) {
        if (error.errno == OsConstants.ENOENT) continue
        throw FileSystemException.errno("Inspect child before removal", error)
      }
      if (OsConstants.S_ISDIR(value.st_mode)) {
        removeTree(child)
      } else {
        try {
          Os.remove(child)
        } catch (error: ErrnoException) {
          if (error.errno == OsConstants.ENOENT) continue
          throw FileSystemException.errno("Remove child", error)
        }
      }
      onFirstRemoval?.invoke()
      onFirstRemoval = null
    }
    io("Remove directory") { Os.remove(directory) }
  }

  /** Stream bytes between two open descriptors in [CHUNK_SIZE] chunks. */
  fun copyContents(from: FileDescriptor, to: FileDescriptor, control: FileCopyControl? = null) {
    val buffer = ByteBuffer.allocateDirect(CHUNK_SIZE)
    while (true) {
      control?.beforeStep()
      buffer.clear()
      val count = io("Read file") { Os.read(from, buffer) }
      if (count <= 0) return
      buffer.flip()
      while (buffer.hasRemaining()) {
        control?.beforeStep()
        val written = io("Write file") { Os.write(to, buffer) }
        if (written <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Write made no progress")
      }
      control?.afterChunk?.invoke(count)
    }
  }

  fun requireRegular(value: StructStat) {
    when {
      OsConstants.S_ISREG(value.st_mode) -> return
      OsConstants.S_ISDIR(value.st_mode) ->
        throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Expected a regular file")
      OsConstants.S_ISLNK(value.st_mode) ->
        throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "File symlinks are not supported")
      else -> throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Only regular files are supported")
    }
  }

  fun requireDirectory(value: StructStat) {
    when {
      OsConstants.S_ISDIR(value.st_mode) -> return
      OsConstants.S_ISLNK(value.st_mode) ->
        throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "Directory symlinks are not supported")
      else -> throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "Expected a directory")
    }
  }

  /** Modification time in milliseconds, with nanosecond precision where the platform has it. */
  fun modificationTime(value: StructStat): Double =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      value.st_mtim.tv_sec * 1000.0 + value.st_mtim.tv_nsec / 1_000_000.0
    } else {
      @Suppress("DEPRECATION")
      value.st_mtime * 1000.0
    }
}
