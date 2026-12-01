package com.margelo.nitro.nitrofilemanager

import android.util.Log
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.DirectorySize
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

@Keep
@DoNotStrip
class HybridDirectory private constructor(private val location: FileSystemLocation) : HybridDirectorySpec() {
  /** Wrap an already resolved backend without re-validating it. */
  constructor(file: UnifiedFile) : this(FileSystemLocation(file))

  /** Resolve a JS-supplied URI. The location must hold a directory or nothing at all. */
  constructor(uri: String) : this(UnifiedFileResolver.resolve(uri, isDirectory = true)) {
    FileSystemDispatcher.sync { file.directoryMetadata() }
  }

  /** Current backend; replaced after a successful move or rename. */
  private val file: UnifiedFile get() = location.current

  /**
   * Current backend for work this object does not track (a relocation destination,
   * persist, a chooser's initial directory). A `content://` backend comes behind its own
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
  override val isDirectory: Boolean get() = true
  override val parentUri: String? get() = file.parentUri

  // Generated properties cannot throw: unavailable metadata reads as undefined.
  override val exists: Boolean get() = metadataOrNull() != null
  override val modificationTime: Double? get() = metadataOrNull()?.modificationTime
  override val creationTime: Double? get() = metadataOrNull()?.creationTime

  private fun metadataOrNull() = try {
    file.directoryMetadata()
  } catch (_: Exception) {
    null
  }

  override fun info(): EntryInfo = FileSystemDispatcher.sync { file.info(isDirectory = true) }

  override fun touch(modificationTime: Double?): Unit = FileSystemDispatcher.sync {
    file.setModificationTime(modificationTime ?: System.currentTimeMillis().toDouble())
  }

  /** Creates this directory, preserving an existing one when [CreateOptions.idempotent] is true. */
  override fun create(options: CreateOptions?): Unit = FileSystemDispatcher.sync {
    val file = file
    if (options?.idempotent == true && file.directoryMetadata() != null) return@sync
    file.createDirectory(intermediates = options?.intermediates ?: false)
  }

  override fun remove(options: DeleteOptions?): Promise<Unit> {
    val file = file
    val idempotent = options?.idempotent ?: false
    return FileSystemDispatcher.async(retaining = file) { file.removeDirectory(idempotent) }
  }

  override fun list(operation: HybridRequestOperationSpec): Promise<HybridDirectoryListingSpec> {
    val file = file
    return FileRequest.run(operation, retaining = file) { steps ->
      ScopedHoldSeams.passList(file)
      // A stop during the walk throws before any child holds access; after it, only commit can fail.
      val children = file.list(steps.listingControl)
      val entries = children.map { child -> if (child.isDirectory) HybridDirectory(child.file) else HybridFile(child.file) }
      try {
        steps.commit()
      } catch (error: Throwable) {
        // Picked children hold access until disposed; release it before the request settles.
        entries.forEach { it.dispose() }
        throw error
      }
      HybridDirectoryListing(entries)
    }
  }

  override fun listInfo(operation: HybridRequestOperationSpec): Promise<Array<EntryInfo>> {
    val file = file
    return FileRequest.run(operation, retaining = file) { steps -> file.listInfo(steps.listingControl).toTypedArray() }
  }

  /** Calculate recursive file bytes on the I/O dispatcher using the captured backend. */
  override fun getSize(operation: HybridRequestOperationSpec): Promise<Double> {
    val file = file
    return FileRequest.run(operation, retaining = file) { steps -> DirectorySize.of(file, steps.listingControl) }
  }

  /** The MIME type hint has no effect for `file://` URIs. */
  override fun createFile(name: String, mimeType: String?): HybridFileSpec {
    FileSystemEntryName.validate(name)
    val child = file.child(name, isDirectory = false)
    FileSystemDispatcher.sync { child.createFile(overwrite = false, intermediates = false, mimeType = mimeType) }
    return HybridFile(child)
  }

  override fun createDirectory(name: String): HybridDirectorySpec {
    FileSystemEntryName.validate(name)
    val child = file.child(name, isDirectory = true)
    FileSystemDispatcher.sync { child.createDirectory(intermediates = false) }
    return HybridDirectory(child)
  }

  override fun copy(
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = FileSystemRelocation.copy(file, isDirectory = true, to, operation, options, onProgress)

  override fun move(
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = FileSystemRelocation.move(location, isDirectory = true, to, operation, options, onProgress)

  override fun rename(newName: String): Promise<Unit> =
    FileSystemRelocation.rename(location, isDirectory = true, newName)

  override fun watch(options: WatchOptions?): HybridFileSystemWatcherSpec = FileSystemDispatcher.sync {
    val backend = file as? JavaFile
      ?: throw FileSystemException(FileSystemErrorCode.UNSUPPORTED_SCHEME, "Only file:// entries can be watched")
    HybridFileSystemWatcher(backend.location, options)
  }
}
