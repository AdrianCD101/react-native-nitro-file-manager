package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.content.res.AssetFileDescriptor
import android.content.res.AssetManager
import com.margelo.nitro.nitrofilemanager.ApplicationContext
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.FileSystemMimeType
import com.margelo.nitro.nitrofilemanager.FileUri
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer

/**
 * The `asset://` backend: the app bundle, read-only by construction, served by
 * `AssetManager`. It has no `stat`: a name is a directory when it lists
 * children and a file when it opens, so an empty directory (which APK packaging
 * drops anyway) reads as missing. There are no timestamps. Every mutation
 * rejects `permissionDenied`, including relocation into the bundle; copying
 * out of it goes through [UnifiedFileCopy].
 */
class AssetFile(val location: FileUri) : UnifiedFile {
  /** `AssetManager` paths are relative to the assets root and never start with `/`. */
  private val assetPath: String = location.path.trimStart('/')

  private val assets: AssetManager
    get() = ApplicationContext.application().assets

  override val uri: String get() = location.uri
  override val basename: String get() = location.basename
  override val parentUri: String? get() = location.parent?.uri
  override val mimeType: String? get() = FileSystemMimeType.fromName(basename)

  override fun fileMetadata(): EntryMetadata? = when (probe()) {
    AssetFileProbe.MISSING -> null
    AssetFileProbe.DIRECTORY -> throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Expected a regular file")
    AssetFileProbe.FILE -> EntryMetadata(size = length(), modificationTime = null, creationTime = null)
  }

  override fun directoryMetadata(): EntryMetadata? = when (probe()) {
    AssetFileProbe.MISSING -> null
    AssetFileProbe.FILE -> throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "Expected a directory")
    AssetFileProbe.DIRECTORY -> EntryMetadata(size = null, modificationTime = null, creationTime = null)
  }

  override fun existingKind(): EntryKind = when (probe()) {
    AssetFileProbe.MISSING -> throw notFound("Resolve entry")
    AssetFileProbe.FILE -> EntryKind.FILE
    AssetFileProbe.DIRECTORY -> EntryKind.DIRECTORY
  }

  override fun child(name: String, isDirectory: Boolean): UnifiedFile = AssetFile(location.child(name, isDirectory))

  override fun sibling(name: String, isDirectory: Boolean): UnifiedFile {
    val parent = location.parent
      ?: throw FileSystemException(FileSystemErrorCode.INVALID_PATH, "The bundle root has no siblings")
    return AssetFile(parent.child(name, isDirectory))
  }

  override fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String?): Unit = throw readOnly()

  override fun readFully(): ByteBuffer {
    val bytes = openFile().use { stream -> stream.readBytes() }
    return ByteBuffer.allocateDirect(bytes.size).put(bytes).apply { flip() }
  }

  override fun forEachChunk(control: FileReadControl?, action: (ByteBuffer) -> Unit) {
    openFile().use { stream ->
      // A compressed asset has no descriptor, so its size stays unknown.
      control?.onOpen?.invoke(length())
      io("Read asset") { FileReadChunks.stream(stream, control, action) }
    }
  }

  override fun write(chunks: List<ByteBuffer>, append: Boolean): Unit = throw readOnly()

  override fun removeFile(idempotent: Boolean): Unit = throw readOnly()

  override fun createDirectory(intermediates: Boolean): Unit = throw readOnly()

  override fun list(): List<ChildEntry> = list(null)

  override fun list(control: FileReadControl?): List<ChildEntry> {
    when (probe()) {
      AssetFileProbe.MISSING -> throw notFound("Open directory")
      AssetFileProbe.FILE -> throw FileSystemException(FileSystemErrorCode.NOT_A_DIRECTORY, "Expected a directory")
      AssetFileProbe.DIRECTORY -> {}
    }
    return names(assetPath).map { name ->
      control?.beforeRead?.invoke()
      val isDirectory = names(childPath(name)).isNotEmpty()
      control?.afterEntry?.invoke()
      return@map ChildEntry(child(name, isDirectory), name, isDirectory)
    }
  }

  override fun listInfo(): List<EntryInfo> = listInfo(null)

  override fun listInfo(control: FileReadControl?): List<EntryInfo> {
    return list(control).map { child ->
      control?.beforeRead?.invoke()
      val snapshot = child.file.info(child.isDirectory)
      if (!snapshot.exists) throw notFound("Read child metadata")
      return@map snapshot
    }
  }

  override fun removeDirectory(idempotent: Boolean): Unit = throw readOnly()

  override fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl?) {
    if (destination is AssetFile) throw readOnly()
    UnifiedFileCopy.copy(this, destination, isDirectory, overwrite, control)
  }

  override fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl): Unit =
    throw readOnly()

  override fun openHandle(mode: FileOpenMode): FileHandleBackend {
    if (mode != FileOpenMode.READ) {
      throw FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The app bundle cannot be opened for writing")
    }
    return AssetHandle(openFile(AssetManager.ACCESS_RANDOM))
  }

  // Probing

  private fun probe(): AssetFileProbe {
    if (assetPath.isEmpty()) return AssetFileProbe.DIRECTORY
    if (names(assetPath).isNotEmpty()) return AssetFileProbe.DIRECTORY
    return try {
      assets.open(assetPath).close()
      AssetFileProbe.FILE
    } catch (_: IOException) {
      AssetFileProbe.MISSING
    }
  }

  /** Child names under [path]; empty for files and for names that do not exist. */
  private fun names(path: String): Array<String> =
    io("Read directory") { assets.list(path) } ?: emptyArray()

  private fun childPath(name: String): String = if (assetPath.isEmpty()) name else "$assetPath/$name"

  /** Open the asset as a regular file with the usual kind errors. */
  private fun openFile(access: Int = AssetManager.ACCESS_STREAMING): InputStream {
    when (probe()) {
      AssetFileProbe.MISSING -> throw notFound("Open file")
      AssetFileProbe.DIRECTORY -> throw FileSystemException(FileSystemErrorCode.IS_A_DIRECTORY, "Expected a regular file")
      AssetFileProbe.FILE -> {}
    }
    return try {
      assets.open(assetPath, access)
    } catch (error: FileNotFoundException) {
      throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "Open file: ${error.message}", error)
    } catch (error: IOException) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Open file: ${error.message}", error)
    }
  }

  /** Descriptor metadata only; compressed assets have no known length here. */
  private fun length(): Long? {
    try {
      assets.openFd(assetPath).use { descriptor ->
        return descriptor.length.takeIf { it != AssetFileDescriptor.UNKNOWN_LENGTH }
      }
    } catch (_: IOException) {
      return null
    }
  }

  private fun readOnly() = FileSystemException(FileSystemErrorCode.PERMISSION_DENIED, "The app bundle is read-only")

  private fun notFound(operation: String) =
    FileSystemException(FileSystemErrorCode.NOT_FOUND, "$operation: no such asset")

  private inline fun <T> io(operation: String, call: () -> T): T = try {
    call()
  } catch (error: IOException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "$operation: ${error.message ?: "I/O error"}", error)
  }
}
