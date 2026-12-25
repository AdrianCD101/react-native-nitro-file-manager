package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.ArrayBuffer
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

/** One bridge object per listing. Children have no C++ wrappers or JNI global roots. */
@Keep
@DoNotStrip
class HybridDirectoryListing(children: List<HybridFileSystemEntrySpec>) : HybridDirectoryListingSpec() {
  private val entries: MutableList<HybridFileSystemEntrySpec?> = children.toMutableList()
  override val kinds: DoubleArray = children.map { if (it.isDirectory) 1.0 else 0.0 }.toDoubleArray()
  override val memorySize: Long = children.sumOf { it.memorySize }

  private fun slot(index: Double): Int {
    if (!index.isFinite() || index < 0 || index >= entries.size || index != index.toInt().toDouble())
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Invalid listing index")
    return index.toInt()
  }

  @Synchronized
  internal fun entry(index: Double): HybridFileSystemEntrySpec = entries[slot(index)]
    ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The listed entry was disposed")

  private fun file(index: Double): HybridFileSpec = entry(index) as? HybridFileSpec
    ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a listed file")

  private fun directory(index: Double): HybridDirectorySpec = entry(index) as? HybridDirectorySpec
    ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a listed directory")

  @Synchronized
  override fun release(index: Double) {
    val slot = slot(index)
    val entry = entries[slot]
    entries[slot] = null
    entry?.dispose()
  }

  @Synchronized
  override fun dispose() {
    entries.forEachIndexed { index, entry -> entries[index] = null; entry?.dispose() }
    super.dispose()
  }

  override fun uri(index: Double): String = entry(index).uri
  override fun basename(index: Double): String = entry(index).basename
  override fun exists(index: Double): Boolean = entry(index).exists
  override fun isDirectory(index: Double): Boolean = entry(index).isDirectory
  override fun modificationTime(index: Double): Double? = entry(index).modificationTime
  override fun parentUri(index: Double): String? = entry(index).parentUri
  override fun create(index: Double, options: CreateOptions?): Unit = entry(index).create(options)
  override fun info(index: Double): EntryInfo = entry(index).info()
  override fun remove(index: Double, options: DeleteOptions?): Promise<Unit> = entry(index).remove(options)
  override fun rename(index: Double, newName: String): Promise<Unit> = entry(index).rename(newName)
  override fun watch(index: Double, options: WatchOptions?): HybridFileSystemWatcherSpec = entry(index).watch(options)
  override fun touch(index: Double, modificationTime: Double?): Unit = entry(index).touch(modificationTime)
  override fun size(index: Double): Double? = file(index).size
  override fun type(index: Double): String? = file(index).type
  override fun open(index: Double, mode: FileOpenMode?): HybridFileHandleSpec = file(index).open(mode)
  override fun openSequential(index: Double): HybridFileHandleSpec = file(index).openSequential()
  override fun text(index: Double): Promise<String> = file(index).text()
  override fun base64(index: Double): Promise<String> = file(index).base64()
  override fun bytes(index: Double): Promise<ArrayBuffer> = file(index).bytes()
  override fun writeText(index: Double, text: String, options: WriteOptions?): Promise<Unit> = file(index).writeText(text, options)
  override fun writeBase64(index: Double, base64: String, options: WriteOptions?): Promise<Unit> = file(index).writeBase64(base64, options)
  override fun writeBytes(index: Double, bytes: ArrayBuffer, options: WriteOptions?): Promise<Unit> = file(index).writeBytes(bytes, options)
  override fun hash(index: Double, algorithm: HashAlgorithm, operation: HybridRequestOperationSpec, onProgress: ((ByteProgress) -> Unit)?): Promise<String> =
    file(index).hash(algorithm, operation, onProgress)
  override fun readCaptureDateTags(index: Double): Promise<CaptureDateTags> = file(index).readCaptureDateTags()
  override fun readCaptureLocation(index: Double): Promise<CaptureLocation?> = file(index).readCaptureLocation()
  override fun contentUri(index: Double): String = file(index).contentUri()
  override fun getSize(index: Double, operation: HybridRequestOperationSpec): Promise<Double> = directory(index).getSize(operation)
  override fun list(index: Double, operation: HybridRequestOperationSpec): Promise<HybridDirectoryListingSpec> = directory(index).list(operation)
  override fun listInfo(index: Double, operation: HybridRequestOperationSpec): Promise<Array<EntryInfo>> = directory(index).listInfo(operation)
  override fun createFile(index: Double, name: String, mimeType: String?): HybridFileSpec = directory(index).createFile(name, mimeType)
  override fun createDirectory(index: Double, name: String): HybridFileSystemEntrySpec = directory(index).createDirectory(name)
  override fun copyTo(
    index: Double,
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = entry(index).copy(to, operation, options, onProgress)
  override fun copyFrom(
    index: Double,
    source: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = source.copy(entry(index), operation, options, onProgress)
  override fun copyBetween(
    index: Double,
    to: HybridDirectoryListingSpec,
    destination: Double,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = entry(index).copy(to.resolve().entry(destination), operation, options, onProgress)
  override fun moveTo(
    index: Double,
    to: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = entry(index).move(to, operation, options, onProgress)
  override fun moveFrom(
    index: Double,
    source: HybridFileSystemEntrySpec,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = source.move(entry(index), operation, options, onProgress)
  override fun moveBetween(
    index: Double,
    to: HybridDirectoryListingSpec,
    destination: Double,
    operation: HybridRequestOperationSpec,
    options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Unit)?,
  ): Promise<Unit> = entry(index).move(to.resolve().entry(destination), operation, options, onProgress)
}
