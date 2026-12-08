package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.nio.ByteBuffer

/**
 * One storage backend behind a `file://`, `content://`, or `asset://` URI. The
 * HybridObjects hold a [UnifiedFile] and never touch paths or streams directly,
 * so the same `HybridFile` serves every scheme.
 *
 * This covers the file and directory lifecycle, whole-file reads and writes,
 * chunked streaming, relocation, and handle opening.
 * Every method throws [FileSystemException]; nothing else escapes.
 */
interface UnifiedFile {
  /** Canonical spelling of the URI this backend was created from. */
  val uri: String

  /** Last path component, decoded. */
  val basename: String

  /** URI of the containing directory, ending in `/`, or null when there is none. */
  val parentUri: String?

  /** MIME type guessed from the name or reported by the provider, or null. */
  val mimeType: String?

  /**
   * Attributes of the regular file at this location, or null when nothing exists
   * there. An entry of another kind (directory, symlink, special file) throws
   * instead of returning null.
   */
  fun fileMetadata(): EntryMetadata?

  /** Provider metadata may open a cloud descriptor; request reads must be interruptible too. */
  fun fileMetadata(control: FileReadControl?): EntryMetadata? = fileMetadata()

  /**
   * Attributes of the directory at this location, or null when nothing exists
   * there. An entry of another kind throws instead of returning null.
   */
  fun directoryMetadata(): EntryMetadata?

  /** Full snapshot; backends with row-based metadata can reuse their MIME column here. */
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

  /** The kind of the existing entry here; `notFound` when nothing exists. */
  fun existingKind(): EntryKind

  /**
   * Set the modification time of the existing entry here to [milliseconds] since the
   * epoch. Only the `file://` backend can; others throw `unsupportedScheme`.
   */
  fun setModificationTime(milliseconds: Double) {
    throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Only file:// entries can be touched")
  }

  /** The entry [name] directly inside this directory. [name] is already validated. */
  fun child(name: String, isDirectory: Boolean): UnifiedFile

  /** The entry [name] beside this one, in the same parent. [name] is already validated. Touches nothing on disk. */
  fun sibling(name: String, isDirectory: Boolean): UnifiedFile

  /**
   * Create an empty regular file. An existing file fails with `alreadyExists`
   * unless [overwrite], which truncates it. Directories and other kinds are
   * never replaced. Missing parents are created only when [intermediates].
   * [mimeType] hints the new document's type on SAF; local files infer it from
   * their name and existing documents keep their type when truncated.
   */
  fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String? = null)

  /** Read the whole file into a direct buffer positioned at zero. Fails if the length changes mid-read. */
  fun readFully(): ByteBuffer

  /**
   * Stream the file through [action] in bounded chunks without materialising it.
   * Reads to EOF, so it tolerates a length change mid-read. Each chunk is valid
   * only for the duration of the call.
   */
  fun forEachChunk(control: FileReadControl? = null, action: (ByteBuffer) -> Unit)

  /**
   * Write every buffer in [chunks], each from its position to its limit and in
   * order, as one operation that replaces the contents or appends after them.
   * Creates a missing file when its parent exists. The buffers must be owned by
   * the caller; JS-owned buffers are copied first, in bounded pieces, because ART
   * places every direct buffer in its large-object space where one allocation the
   * size of a large file can fail even when the heap has room.
   */
  fun write(chunks: List<ByteBuffer>, append: Boolean)

  /** Write a single buffer; see the chunked overload. */
  fun write(bytes: ByteBuffer, append: Boolean) = write(listOf(bytes), append)

  /** Stream [source] into an already created, empty destination. Provider backends keep one output stream open. */
  fun writeFrom(source: UnifiedFile, control: FileCopyControl? = null) {
    source.forEachChunk(control?.readControl) { chunk -> control.writeCounted(chunk) { write(it, append = true) } }
  }

  /** Remove the regular file. A missing file is ignored when [idempotent] and fails with `notFound` otherwise. */
  fun removeFile(idempotent: Boolean)

  /**
   * Create the directory, and its missing ancestors when [intermediates]. An
   * existing directory fails with `alreadyExists`; an existing file with `notADirectory`.
   */
  fun createDirectory(intermediates: Boolean)

  /** Immediate children that are regular files or directories; other kinds are skipped. */
  fun list(): List<ChildEntry>

  /** Copies can interrupt provider enumeration as well as source reads. */
  fun list(control: FileReadControl?): List<ChildEntry> = list()

  /** Immediate metadata snapshots with the same selection as [list]; every returned entry exists. */
  fun listInfo(): List<EntryInfo>

  /** Requests can stop between entries and interrupt a provider's children query. */
  fun listInfo(control: FileReadControl?): List<EntryInfo> = listInfo()

  /** Remove the directory and its whole subtree. A missing directory is ignored when [idempotent]. */
  fun removeDirectory(idempotent: Boolean)

  /**
   * Copy this entry to the exact, already resolved [destination]. [isDirectory]
   * is the kind this object represents. Callers reject relocation hazards first
   * ([RelocationHazards]); `file://` entries also check their paths here. A same-kind
   * entry at the destination is replaced only when [overwrite]; kind mismatches always reject.
   */
  fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl? = null)

  /**
   * Move this entry to the exact, already resolved [destination] with the [copyTo] conflict
   * rules. A move within one filesystem or one provider folder is one rename, committed through
   * [control]. Any other move copies through [MoveControl.copy], then removes this entry, which
   * cannot be stopped. This object is unchanged; the caller swaps its location to [destination]
   * on success.
   */
  fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl)

  /**
   * Open the existing regular file for a `FileHandle` and return the backend,
   * which the handle owns from here on. Never creates: a missing file is `notFound`.
   * [FileOpenMode.TRUNCATE] clears existing contents on open. Every mode starts
   * at byte zero except [FileOpenMode.APPEND],
   * which starts at the end and forces each write to the end.
   */
  fun openHandle(mode: FileOpenMode): FileHandleBackend

  /**
   * Open the existing regular file for reading front to back, as `readableStream()` reads.
   * Unlike [openHandle], a provider stream that cannot seek is accepted; every other backend
   * serves seekable files, so this is `openHandle(READ)`.
   */
  fun openSequentialRead(): FileHandleBackend = openHandle(FileOpenMode.READ)
}
