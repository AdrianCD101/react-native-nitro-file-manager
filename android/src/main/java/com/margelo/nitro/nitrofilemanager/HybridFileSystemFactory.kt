package com.margelo.nitro.nitrofilemanager

import android.os.Environment
import android.os.StatFs
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.nitrofilemanager.unifiedfile.EntryKind
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import java.io.File

@Keep
@DoNotStrip
class HybridFileSystemFactory : HybridFileSystemFactorySpec() {
  override val supportsPublish: Boolean
    get() = PublishCopy.isSupported

  override val cacheDirectory: String
    get() = directoryUri(ApplicationContext.application().cacheDir)

  override val documentDirectory: String
    get() = directoryUri(ApplicationContext.application().filesDir)

  override val noBackupDirectory: String
    get() = directoryUri(ApplicationContext.application().noBackupFilesDir)

  override val bundleDirectory: String
    get() = "asset:///"

  override val libraryDirectory: String?
    get() = null

  override val externalCacheDirectory: String?
    get() = ApplicationContext.application().externalCacheDir?.let { directoryUri(it) }

  override val externalFilesDirectory: String?
    get() = ApplicationContext.application().getExternalFilesDir(null)?.let { directoryUri(it) }

  /** Available app-specific external volumes in Android's order, primary first. */
  override val externalFilesDirectories: Array<String>
    get() = ApplicationContext.application().getExternalFilesDirs(null).filterNotNull().map { directoryUri(it) }.toTypedArray()

  override val appleSharedContainers: Map<String, String>
    get() = emptyMap()

  override fun getTotalDiskSpace(): Double = FileSystemDispatcher.sync {
    StatFs(ApplicationContext.application().filesDir.absolutePath).totalBytes.toDouble()
  }

  override fun getAvailableDiskSpace(): Double = FileSystemDispatcher.sync {
    StatFs(ApplicationContext.application().filesDir.absolutePath).availableBytes.toDouble()
  }

  override val downloadDirectory: String?
    get() = publicDirectoryUri(Environment.DIRECTORY_DOWNLOADS)

  override val dcimDirectory: String?
    get() = publicDirectoryUri(Environment.DIRECTORY_DCIM)

  override val picturesDirectory: String?
    get() = publicDirectoryUri(Environment.DIRECTORY_PICTURES)

  override val moviesDirectory: String?
    get() = publicDirectoryUri(Environment.DIRECTORY_MOVIES)

  override val musicDirectory: String?
    get() = publicDirectoryUri(Environment.DIRECTORY_MUSIC)

  override fun createRequestOperation(): HybridRequestOperationSpec = HybridRequestOperation()

  override fun createPublishOperation(): HybridPublishOperationSpec = HybridPublishOperation()

  override fun publish(operation: HybridPublishOperationSpec, file: EntryReference, options: PublishRequest?): com.margelo.nitro.core.Promise<HybridFileSpec> {
    val request = operation as? HybridPublishOperation
      ?: return com.margelo.nitro.core.Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a publish operation created by this library"))
    request.begin()
    val entry = file.resolve()
    if (entry.isDirectory) return com.margelo.nitro.core.Promise.rejected(FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Publish requires a file"))
    val source = (entry as? HybridFile)?.backend
      ?: return com.margelo.nitro.core.Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a file created by this library"))
    return FileSystemDispatcher.async { PublishCopy.copy(source, options, request) }
  }

  override fun createFile(uri: String): HybridFileSpec = HybridFile(uri)

  override fun createDirectory(uri: String): HybridDirectorySpec = HybridDirectory(uri)

  /** Resolve an existing entry to a typed object; `notFound` when nothing is there. */
  override fun entry(uri: String): HybridFileSystemEntrySpec = FileSystemDispatcher.sync {
    val probe = UnifiedFileResolver.resolve(uri)
    when (probe.existingKind()) {
      EntryKind.DIRECTORY -> HybridDirectory(UnifiedFileResolver.resolve(uri, isDirectory = true))
      EntryKind.FILE -> HybridFile(probe)
    }
  }

  /** Returns the entry at [uri], or null only when it or an ancestor is missing; other failures throw. */
  override fun findEntry(uri: String): HybridFileSystemEntrySpec? {
    try {
      return entry(uri)
    } catch (error: FileSystemException) {
      if (error.code == FileSystemErrorCode.NOT_FOUND) return null
      throw error
    }
  }

  // Spell sandbox directories with the same encoder as entry URIs so parentUri comparisons hold.
  private fun directoryUri(directory: File): String =
    FileUri.fromPath(directory.absolutePath, isDirectory = true).uri

}
