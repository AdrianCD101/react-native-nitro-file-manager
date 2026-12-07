package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.system.StructStat
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemEntryName
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.FileSystemMimeType
import com.margelo.nitro.nitrofilemanager.FileUri
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.MODE_DIRECTORY
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.MODE_FILE
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.closing
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.fstat
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.io
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.modificationTime
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.removeTree
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.requireDirectory
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFileIO.requireRegular
import java.io.FileDescriptor
import java.nio.ByteBuffer

/**
 * The `file://` backend, built on `android.system.Os` rather than `java.io.File`
 * so it keeps the iOS descriptor semantics: `lstat` kind checks that reject leaf
 * symlinks, `O_NOFOLLOW | O_CLOEXEC` on every open, exclusive creation, and
 * truncation only after the open descriptor is confirmed to be a regular file.
 * Every libc failure maps through errno, so error codes match iOS by construction.
 * Descriptor primitives live in [JavaFileIO]; copies and moves in [JavaFileRelocation].
 */
class JavaFile private constructor(val location: FileUri, private val importedMimeType: ImportedMimeType?) : UnifiedFile {
  constructor(location: FileUri) : this(location, null)

  private val path: String get() = location.path

  override val uri: String get() = location.uri
  override val basename: String get() = location.basename
  override val parentUri: String? get() = location.parent?.uri

  override val mimeType: String?
    get() = if (importedMimeType != null) importedMimeType.value else FileSystemMimeType.fromName(basename)

  /** Location changes end the import metadata snapshot. This is still a JavaFile,
   * preserving concrete backend capabilities and existing native casts. */
  internal fun withoutImportedMimeType(): JavaFile = if (importedMimeType == null) this else JavaFile(location)

  override fun fileMetadata(): EntryMetadata? {
    val value = lstatOrNull("Read file metadata") ?: return null
    requireRegular(value)
    return EntryMetadata(size = value.st_size, modificationTime = modificationTime(value))
  }

  override fun directoryMetadata(): EntryMetadata? {
    val value = lstatOrNull("Read directory metadata") ?: return null
    requireDirectory(value)
    return EntryMetadata(size = null, modificationTime = modificationTime(value))
  }

  override fun setModificationTime(milliseconds: Double) {
    // NaN would otherwise become 0 (1970) and a negative time an IllegalArgumentException.
    if (!milliseconds.isFinite() || milliseconds < 0 || milliseconds > MAX_DATE_MILLISECONDS) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "modificationTime must be a finite number of milliseconds from 0 to 8.64e15")
    }
    io("Touch entry") { Os.lstat(path) }
    if (!java.io.File(path).setLastModified(milliseconds.toLong())) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Touch entry: the modification time could not be set")
    }
  }

  override fun existingKind(): EntryKind {
    val value = io("Resolve entry") { Os.lstat(path) }
    if (OsConstants.S_ISDIR(value.st_mode)) return EntryKind.DIRECTORY
    requireRegular(value)
    return EntryKind.FILE
  }

  override fun child(name: String, isDirectory: Boolean): UnifiedFile {
    // Opened provider entries can later be copied into a local directory. Their
    // display names must never become path traversal in that destination either.
    FileSystemEntryName.validate(name)
    return JavaFile(location.child(name, isDirectory))
  }

  override fun sibling(name: String, isDirectory: Boolean): UnifiedFile {
    val parent = location.parent
      ?: throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "The filesystem root has no siblings")
    return JavaFile(parent.child(name, isDirectory))
  }

  override fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String?) {
    if (intermediates) createParents()
    val exclusive = if (overwrite) 0 else OsConstants.O_EXCL
    val descriptor = openRegular("Create file", OsConstants.O_WRONLY or OsConstants.O_CREAT or exclusive, MODE_FILE)
    closing(descriptor) {
      if (overwrite) io("Truncate file") { Os.ftruncate(descriptor, 0) }
    }
  }

  override fun readFully(): ByteBuffer {
    val descriptor = openRegular("Open file", OsConstants.O_RDONLY)
    return closing(descriptor) {
      val length = fstat(descriptor).st_size
      if (length > Int.MAX_VALUE) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "File is too large to read into memory")
      val buffer = ByteBuffer.allocateDirect(length.toInt())
      readExactly(descriptor, buffer)
      buffer.flip()
      buffer
    }
  }

  override fun forEachChunk(control: FileReadControl?, action: (ByteBuffer) -> Unit) {
    val descriptor = openRegular("Open file", OsConstants.O_RDONLY)
    closing(descriptor) {
      control?.onOpen?.invoke(io("Read file size") { Os.fstat(descriptor).st_size })
      FileReadChunks.descriptor(control, { buffer -> io("Read file") { Os.read(descriptor, buffer) } }, action)
    }
  }

  override fun write(chunks: List<ByteBuffer>, append: Boolean) {
    val flags = OsConstants.O_WRONLY or OsConstants.O_CREAT or (if (append) OsConstants.O_APPEND else 0)
    val descriptor = openRegular("Open file", flags, MODE_FILE)
    closing(descriptor) {
      // Never pass O_TRUNC to open: the descriptor must be confirmed regular first.
      if (!append) io("Truncate file") { Os.ftruncate(descriptor, 0) }
      for (bytes in chunks) {
        while (bytes.hasRemaining()) {
          val count = io("Write file") { Os.write(descriptor, bytes) }
          if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Write made no progress")
        }
      }
    }
  }

  override fun removeFile(idempotent: Boolean) {
    val value = try {
      Os.lstat(path)
    } catch (error: ErrnoException) {
      if (idempotent && error.errno == OsConstants.ENOENT) return
      throw FileSystemException.errno("Inspect file before removal", error)
    }
    requireRegular(value)
    // remove(3) on a confirmed regular file; a concurrent swap to a directory is not deleted recursively.
    io("Remove file") { Os.remove(path) }
  }

  override fun createDirectory(intermediates: Boolean) {
    if (intermediates) createParents()
    lstatOrNull("Check directory type")?.let { value ->
      if (OsConstants.S_ISDIR(value.st_mode)) {
        throw FileSystemException(FileSystemErrorCode.ALREADY_EXISTS, "Directory already exists")
      }
      requireDirectory(value)
    }
    io("Create directory") { Os.mkdir(path, MODE_DIRECTORY) }
  }

  override fun list(): List<ChildEntry> = list(null)

  override fun list(control: FileReadControl?): List<ChildEntry> {
    return JavaFileIO.mapChildren(path, control) { name, value ->
      val isDirectory = OsConstants.S_ISDIR(value.st_mode)
      return@mapChildren ChildEntry(child(name, isDirectory), name, isDirectory)
    }
  }

  override fun listInfo(): List<EntryInfo> = listInfo(null)

  override fun listInfo(control: FileReadControl?): List<EntryInfo> {
    return JavaFileIO.mapChildren(path, control) { name, value ->
      val isDirectory = OsConstants.S_ISDIR(value.st_mode)
      val child = location.child(name, isDirectory)
      return@mapChildren EntryInfo(
        uri = child.uri,
        basename = child.basename,
        exists = true,
        isDirectory = isDirectory,
        size = if (isDirectory) null else value.st_size.toDouble(),
        type = if (isDirectory) null else FileSystemMimeType.fromName(name),
        modificationTime = modificationTime(value),
      )
    }
  }

  override fun removeDirectory(idempotent: Boolean) {
    val value = try {
      Os.lstat(path)
    } catch (error: ErrnoException) {
      if (idempotent && error.errno == OsConstants.ENOENT) return
      throw FileSystemException.errno("Inspect directory before removal", error)
    }
    requireDirectory(value)
    removeTree(path)
  }

  /** Same-backend copies stay on descriptors; other backends go through the interface. */
  override fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl?) {
    when (destination) {
      is JavaFile -> JavaFileRelocation.copy(path, destination.path, isDirectory, overwrite, control)
      is AssetFile -> throw readOnlyBundle()
      else -> UnifiedFileCopy.copy(this, destination, isDirectory, overwrite, control)
    }
  }

  /** A cross-backend move is copy then remove, and is not atomic. */
  override fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl) {
    when (destination) {
      is JavaFile -> JavaFileRelocation.move(path, destination.path, isDirectory, overwrite, control)
      is AssetFile -> throw readOnlyBundle()
      else -> {
        control.copy()
        if (isDirectory) removeDirectory(idempotent = false) else removeFile(idempotent = false)
      }
    }
  }

  override fun openHandle(mode: FileOpenMode): FileHandleBackend {
    val access = when (mode) {
      FileOpenMode.READ -> OsConstants.O_RDONLY
      FileOpenMode.WRITE, FileOpenMode.TRUNCATE -> OsConstants.O_WRONLY
      FileOpenMode.READWRITE -> OsConstants.O_RDWR
      FileOpenMode.APPEND -> OsConstants.O_WRONLY or OsConstants.O_APPEND
    }
    val descriptor = openRegular("Open file", access)
    try {
      // Clear only the validated regular descriptor; opening never creates a missing file.
      if (mode == FileOpenMode.TRUNCATE) {
        io("Truncate file") { Os.ftruncate(descriptor, 0) }
      }
      if (mode == FileOpenMode.APPEND) {
        io("Seek to end of file") { Os.lseek(descriptor, 0, OsConstants.SEEK_END) }
      }
    } catch (error: Throwable) {
      runCatching { Os.close(descriptor) }
      throw error
    }
    return DescriptorHandle(descriptor)
  }

  private fun readOnlyBundle() = FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The app bundle is read-only")

  // Descriptor helpers bound to this path

  private fun openRegular(operation: String, flags: Int, mode: Int = 0): FileDescriptor =
    JavaFileIO.openRegular(path, operation, flags, mode)

  private fun lstatOrNull(operation: String): StructStat? = JavaFileIO.lstatOrNull(path, operation)

  /** Fill [buffer] and require EOF right after it, so a length change mid-read fails loudly. */
  private fun readExactly(descriptor: FileDescriptor, buffer: ByteBuffer) {
    while (buffer.hasRemaining()) {
      val count = io("Read file") { Os.read(descriptor, buffer) }
      if (count <= 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "File shrank while reading")
    }
    val probe = ByteBuffer.allocate(1)
    val extra = io("Read file") { Os.read(descriptor, probe) }
    if (extra != 0) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "File grew while reading")
  }

  /** Create missing ancestors of the parent directory, innermost last. */
  private fun createParents() {
    val missing = ArrayDeque<String>()
    var ancestor = location.parent
    while (ancestor != null && ancestor.path != "/") {
      try {
        Os.lstat(ancestor.path)
        break
      } catch (error: ErrnoException) {
        if (error.errno != OsConstants.ENOENT) throw FileSystemException.errno("Open parent directory", error)
        missing.addFirst(ancestor.path)
        ancestor = ancestor.parent
      }
    }
    for (directory in missing) {
      try {
        Os.mkdir(directory, MODE_DIRECTORY)
      } catch (error: ErrnoException) {
        if (error.errno != OsConstants.EEXIST) throw FileSystemException.errno("Create parent directory", error)
      }
    }
  }

  companion object {
    /** The latest instant a JS `Date` holds, in milliseconds since the epoch. */
    private const val MAX_DATE_MILLISECONDS = 8_640_000_000_000_000.0

    /** Native-only provenance for the returned import; URI reconstruction and
     * listing intentionally construct ordinary extension-inferred local backends. */
    internal fun fromImport(location: FileUri, mimeType: String?): JavaFile = JavaFile(location, ImportedMimeType(mimeType))
  }
}
