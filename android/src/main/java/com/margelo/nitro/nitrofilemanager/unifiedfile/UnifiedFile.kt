package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.nio.ByteBuffer

/**
 * One storage backend behind a `file://`, `content://`, or `asset://` URI.
 * Every method throws [FileSystemException]; nothing else escapes.
 */
interface UnifiedFile {
  /** Canonical spelling of the URI this backend was created from. */
  val uri: String

  /** Last path component, decoded. */
  val basename: String

  /** URI of the containing directory, ending in `/`, or null when there is none. */
  val parentUri: String?

  /** Reported by the provider or guessed from the name. */
  val mimeType: String?

  /** Null when nothing exists here; an entry of another kind throws instead. */
  fun fileMetadata(): EntryMetadata?

  /** Provider metadata may open a cloud descriptor; request reads must be interruptible too. */
  fun fileMetadata(control: FileReadControl?): EntryMetadata? = fileMetadata()

  /** Null when nothing exists here; an entry of another kind throws instead. */
  fun directoryMetadata(): EntryMetadata?

  /** Backends with row-based metadata override this to reuse their MIME column. */
  fun info(isDirectory: Boolean): EntryInfo {
    val value = if (isDirectory) directoryMetadata() else fileMetadata()
    return EntryInfo(
      uri = uri,
      basename = basename,
      exists = value != null,
      isDirectory = isDirectory,
      size = if (isDirectory) null else value?.size?.toDouble(),
      type = if (isDirectory) null else mimeType,
      modificationTime = value?.modificationTime,
    )
  }

  /** Throws `notFound` when nothing exists. */
  fun existingKind(): EntryKind

  /** Only the `file://` backend can; others throw `unsupportedScheme`. */
  fun setModificationTime(milliseconds: Double) {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Only file:// entries can be touched")
  }

  /** [name] is already validated. */
  fun child(name: String, isDirectory: Boolean): UnifiedFile

  /** [name] is already validated. Touches nothing on disk. */
  fun sibling(name: String, isDirectory: Boolean): UnifiedFile

  /**
   * [overwrite] truncates an existing file; other kinds are never replaced. [mimeType] is a SAF
   * hint; local files infer theirs from the name, and a truncated document keeps its type.
   */
  fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String? = null)

  /** Returns a direct buffer at position zero. Fails if the length changes mid-read. */
  fun readFully(): ByteBuffer

  /** Reads to EOF, so it tolerates a length change. Each chunk is valid only during [action]. */
  fun forEachChunk(control: FileReadControl? = null, action: (ByteBuffer) -> Unit)

  /**
   * Creates a missing file when its parent exists. The buffers must be caller-owned: JS buffers are
   * copied first in bounded pieces, as one file-sized direct buffer can fail in ART's large-object
   * space even when the heap has room.
   */
  fun write(chunks: List<ByteBuffer>, append: Boolean)

  fun write(bytes: ByteBuffer, append: Boolean) = write(listOf(bytes), append)

  /** The destination is already created and empty. Provider backends keep one stream open. */
  fun writeFrom(source: UnifiedFile, control: FileCopyControl? = null) {
    source.forEachChunk(control?.readControl) { chunk -> control.writeCounted(chunk) { write(it, append = true) } }
  }

  /** A missing file fails `notFound` unless [idempotent]. */
  fun removeFile(idempotent: Boolean)

  /** An existing directory fails `alreadyExists`; an existing file `notADirectory`. */
  fun createDirectory(intermediates: Boolean)

  /** Kinds other than regular file and directory are skipped. */
  fun list(): List<ChildEntry>

  /** Copies can interrupt provider enumeration as well as source reads. */
  fun list(control: FileReadControl?): List<ChildEntry> = list()

  /** Same selection as [list]; every returned entry exists. */
  fun listInfo(): List<EntryInfo>

  /** Requests can stop between entries and interrupt a provider's children query. */
  fun listInfo(control: FileReadControl?): List<EntryInfo> = listInfo()

  /** Removes the whole subtree. A missing directory is ignored when [idempotent]. */
  fun removeDirectory(idempotent: Boolean)

  /**
   * Callers reject [RelocationHazards] first; `file://` also checks its paths here. [overwrite]
   * replaces only a same-kind entry.
   */
  fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl? = null)

  /**
   * A move within one filesystem or provider folder is one rename; any other copies, then removes
   * this entry, which cannot be stopped. The caller swaps its location on success.
   */
  fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl)

  /**
   * Never creates: a missing file is `notFound`. The handle owns the backend. Only
   * [FileOpenMode.APPEND] starts at the end, and it forces each write to the end.
   */
  fun openHandle(mode: FileOpenMode): FileHandleBackend

  /** Unlike [openHandle], accepts a provider stream that cannot seek. */
  fun openSequentialRead(): FileHandleBackend = openHandle(FileOpenMode.READ)
}
