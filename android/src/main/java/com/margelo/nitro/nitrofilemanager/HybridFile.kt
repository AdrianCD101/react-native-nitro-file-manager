package com.margelo.nitro.nitrofilemanager

import android.util.Log
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AssetFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import com.margelo.nitro.nitrofilemanager.unifiedfile.readText
import com.margelo.nitro.nitrofilemanager.unifiedfile.writeText
import java.nio.ByteBuffer

@Keep
@DoNotStrip
class HybridFile private constructor(private val location: FileSystemLocation) : HybridFileSpec() {
  /** Wrap an already resolved backend without re-validating it. */
  constructor(file: UnifiedFile) : this(FileSystemLocation(file))

  /** The location must hold a regular file or nothing at all. */
  constructor(uri: String) : this(UnifiedFileResolver.resolve(uri)) {
    FileSystemDispatcher.sync { file.fileMetadata() }
  }

  private val file: UnifiedFile get() = location.current

  /** A `content://` backend gets its own holder, so untracked work survives a dispose. */
  internal val backend: UnifiedFile get() = location.current.let { (it as? AccessLeasedFile)?.separateHolder() ?: it }

  /**
   * Stops being a holder now instead of at collection. Idempotent and must not throw: Nitro then
   * clears the JS object's native state.
   */
  override fun dispose() {
    runCatching { location.release() }.onFailure { Log.w("NitroFileManager", "Entry access release failed", it) }
    super.dispose()
  }

  /** Drives Hermes collection; see [ENTRY_MEMORY_SIZE]. */
  override val memorySize: Long get() = ENTRY_MEMORY_SIZE

  override val uri: String get() = file.uri
  override val basename: String get() = file.basename
  override val isDirectory: Boolean get() = false
  override val parentUri: String? get() = file.parentUri

  // Generated properties cannot throw: unavailable metadata reads as undefined.
  override val type: String? get() = try {
    file.mimeType
  } catch (_: Exception) {
    null
  }
  override val exists: Boolean get() = metadataOrNull() != null
  override val size: Double? get() = metadataOrNull()?.size?.toDouble()
  override val modificationTime: Double? get() = metadataOrNull()?.modificationTime

  private fun metadataOrNull() = try {
    file.fileMetadata()
  } catch (_: Exception) {
    null
  }

  override fun info(): EntryInfo = FileSystemDispatcher.sync { file.info(isDirectory = false) }

  override fun touch(modificationTime: Double?): Unit = FileSystemDispatcher.sync {
    file.setModificationTime(modificationTime ?: System.currentTimeMillis().toDouble())
  }

  override fun contentUri(): String = FileSystemDispatcher.sync {
    when (val backend = file) {
      is JavaFile -> NitroFileManagerFileProvider.uriFor(backend)
      is AssetFile -> throw FileSystemException(
        FileSystemErrorCode.UNSUPPORTED_SCHEME,
        "An asset:// file cannot be shared; copy it to a file:// location first",
      )
      else -> backend.uri
    }
  }

  override fun create(options: CreateOptions?): Unit = FileSystemDispatcher.sync {
    file.createFile(overwrite = options?.overwrite ?: false, intermediates = options?.intermediates ?: false)
  }

  override fun remove(options: DeleteOptions?): Promise<Unit> {
    val file = file
    val idempotent = options?.idempotent ?: false
    return FileSystemDispatcher.async(retaining = file) { file.removeFile(idempotent) }
  }

  override fun text(): Promise<String> {
    val file = file
    return FileSystemDispatcher.async(retaining = file) {
      SnapshotReadHoldSeams.pass(file.uri, file is AccessLeasedFile)
      file.readText()
    }
  }

  override fun writeText(text: String, options: WriteOptions?): Promise<Unit> {
    val file = file
    val append = options?.append ?: false
    return FileSystemDispatcher.async(retaining = file) { file.writeText(text, append) }
  }

  override fun copy(
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = FileSystemRelocation.copy(file, isDirectory = false, to, operation, options, onProgress)

  override fun move(
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = FileSystemRelocation.move(location, isDirectory = false, to, operation, options, onProgress)

  override fun rename(newName: String): Promise<Unit> =
    FileSystemRelocation.rename(location, isDirectory = false, newName)

  /** A later move or rename of this File does not affect the handle. */
  override fun open(mode: FileOpenMode?): HybridFileHandleSpec {
    val resolved = mode ?: FileOpenMode.READ
    val backend = FileSystemDispatcher.sync { file.openHandle(resolved) }
    return HybridFileHandle(backend, resolved)
  }

  override fun openSequential(): HybridFileHandleSpec {
    val backend = FileSystemDispatcher.sync { file.openSequentialRead() }
    return HybridFileHandle(backend, FileOpenMode.READ)
  }

  override fun base64(): Promise<String> {
    val file = file
    return FileSystemDispatcher.async(retaining = file) {
      SnapshotReadHoldSeams.pass(file.uri, file is AccessLeasedFile)
      val buffer = file.readFully()
      val bytes = ByteArray(buffer.remaining())
      buffer.get(bytes)
      FileSystemBase64.encode(bytes)
    }
  }

  /** Bounded by the Java heap: the buffer lives in ART's large-object space. */
  override fun bytes(): Promise<ArrayBuffer> {
    val file = file
    return FileSystemDispatcher.async(retaining = file) {
      SnapshotReadHoldSeams.pass(file.uri, file is AccessLeasedFile)
      ArrayBuffer.wrap(file.readFully())
    }
  }

  override fun readCaptureDateTags(): Promise<CaptureDateTags> {
    val file = file
    return FileSystemDispatcher.async(retaining = file) { CaptureDateTags.read(file) }
  }

  override fun readCaptureLocation(): Promise<CaptureLocation?> {
    val file = file
    return FileSystemDispatcher.async(retaining = file) { CaptureLocation.read(file) }
  }

  override fun writeBase64(base64: String, options: WriteOptions?): Promise<Unit> {
    val file = file
    val append = options?.append ?: false
    return FileSystemDispatcher.async(retaining = file) {
      // Decode before opening so a bad payload never creates or truncates the file.
      file.write(ByteBuffer.wrap(FileSystemBase64.decode(base64)), append)
    }
  }

  override fun writeBytes(bytes: ArrayBuffer, options: WriteOptions?): Promise<Unit> {
    val file = file
    val append = options?.append ?: false
    // A JS-owned buffer is valid only during this call, so it is snapshotted now in bounded
    // pieces; a native-owned buffer stays alive in the closure and needs no copy.
    val source = bytes.getBuffer(copyIfNeeded = false)
    val chunks = if (bytes.isOwner) listOf(source) else source.directChunks()
    return FileSystemDispatcher.async(retaining = file) { file.write(chunks.map { it.duplicate() }, append) }
  }

  override fun hash(algorithm: HashAlgorithm, operation: HybridRequestOperationSpec, onProgress: ((ByteProgress) -> Unit)?): Promise<String> {
    val file = file
    return FileRequest.run(operation, retaining = file, onProgress = onProgress) { steps ->
      SnapshotReadHoldSeams.pass(file.uri, file is AccessLeasedFile)
      FileSystemFileHash.digest(file, algorithm, steps)
    }
  }

  override fun watch(options: WatchOptions?): HybridFileSystemWatcherSpec = FileSystemDispatcher.sync {
    val backend = file as? JavaFile
      ?: throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Only file:// entries can be watched")
    HybridFileSystemWatcher(backend.location, options)
  }
}
