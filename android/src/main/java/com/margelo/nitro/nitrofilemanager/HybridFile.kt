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

  /** Resolve a JS-supplied URI. The location must hold a regular file or nothing at all. */
  constructor(uri: String) : this(UnifiedFileResolver.resolve(uri)) {
    FileSystemDispatcher.sync { file.fileMetadata() }
  }

  /** Current backend; replaced after a successful move or rename. */
  private val file: UnifiedFile get() = location.current

  /**
   * Current backend for work this object does not track (a relocation destination,
   * persist, share, export, gallery save). A `content://` backend comes behind its own
   * holder, so that work keeps access even if this object is disposed meanwhile.
   */
  internal val backend: UnifiedFile get() = location.current.let { (it as? AccessLeasedFile)?.separateHolder() ?: it }

  /**
   * Internal (the public wrapper hides it; tests reach it with `nativeEntryOf`): stop
   * being a holder now instead of at collection. Idempotent; must not throw. Nitro then
   * clears the JS object's native state, so later calls through it are a programming error.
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

  /** The handle captures the current backend; a later move or rename of this File does not affect it. */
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

  /**
   * The direct buffer from the backend is wrapped once; the result is owned by
   * native code. It lives in the ART large-object space, so a whole-file read is
   * bounded by the app's Java heap; streams and handles are for anything larger.
   */
  override fun bytes(): Promise<ArrayBuffer> {
    val file = file
    return FileSystemDispatcher.async(retaining = file) {
      SnapshotReadHoldSeams.pass(file.uri, file is AccessLeasedFile)
      ArrayBuffer.wrap(file.readFully())
    }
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
    // A JS-owned buffer is only valid for the duration of this call: snapshot it
    // now, on the JS thread, before the work moves to the dispatcher. The snapshot
    // is taken once and in bounded pieces (see `UnifiedFile.write`); a native-owned
    // buffer stays alive while the closure holds it, so it is used without a copy.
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
