package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.net.Uri
import com.margelo.nitro.nitrofilemanager.EntryInfo
import com.margelo.nitro.nitrofilemanager.FileOpenMode
import com.margelo.nitro.nitrofilemanager.NativeLifetime
import com.margelo.nitro.nitrofilemanager.PickerAccessLease
import com.margelo.nitro.nitrofilemanager.PickerLiveAccess
import java.nio.ByteBuffer

/**
 * The backend owns access: its holder lease lasts while the object is reachable,
 * unless its owning entry releases it first ([release]). Work that must outlive that
 * release retains its own lease ([retainAccess]), and work the owning entry does not
 * track gets its own object ([separateHolder]).
 */
internal class AccessLeasedFile(val delegate: UnifiedFile, private val grantUri: Uri) : UnifiedFile {
  private val holder = NativeLifetime.watch(this, PickerLiveAccess.retain(grantUri))

  /** Give this object's holder lease up now instead of at collection. Idempotent. */
  fun release() = holder.close()

  /** A lease for one operation on this backend, closed by that operation when it settles. */
  fun retainAccess(): PickerAccessLease = PickerLiveAccess.retain(grantUri)

  /** The same document behind a second holder, so its user does not depend on this object's lease. */
  fun separateHolder(): AccessLeasedFile = AccessLeasedFile(delegate, grantUri)

  private inline fun <T> access(work: () -> T): T {
    try { return work() } finally { NativeLifetime.keepAlive(this) }
  }

  /** A handle that holds its own lease until it closes, so it outlives this object's. */
  private inline fun retained(open: () -> FileHandleBackend): FileHandleBackend = access {
    val lease = PickerLiveAccess.retain(grantUri)
    try {
      return@access RetainedFileHandle(open(), lease)
    } catch (error: Throwable) {
      lease.close()
      throw error
    }
  }

  override val uri: String get() = access { delegate.uri }
  override val basename: String get() = access { delegate.basename }
  override val parentUri: String? get() = access { delegate.parentUri }
  override val mimeType: String? get() = access { delegate.mimeType }
  override fun fileMetadata(): EntryMetadata? = access { delegate.fileMetadata() }
  override fun fileMetadata(control: FileReadControl?): EntryMetadata? = access { delegate.fileMetadata(control) }
  override fun directoryMetadata(): EntryMetadata? = access { delegate.directoryMetadata() }
  override fun info(isDirectory: Boolean): EntryInfo = access { delegate.info(isDirectory) }
  override fun existingKind(): EntryKind = access { delegate.existingKind() }
  override fun setModificationTime(milliseconds: Double) = access { delegate.setModificationTime(milliseconds) }
  override fun child(name: String, isDirectory: Boolean): UnifiedFile = access {
    AccessLeasedFile(delegate.child(name, isDirectory), grantUri)
  }
  override fun sibling(name: String, isDirectory: Boolean): UnifiedFile = access {
    AccessLeasedFile(delegate.sibling(name, isDirectory), grantUri)
  }
  override fun createFile(overwrite: Boolean, intermediates: Boolean, mimeType: String?) = access {
    delegate.createFile(overwrite, intermediates, mimeType)
  }
  override fun createDirectory(intermediates: Boolean) = access { delegate.createDirectory(intermediates) }
  override fun readFully(): ByteBuffer = access { delegate.readFully() }
  override fun forEachChunk(control: FileReadControl?, action: (ByteBuffer) -> Unit) = access { delegate.forEachChunk(control, action) }
  override fun write(chunks: List<ByteBuffer>, append: Boolean) = access { delegate.write(chunks, append) }
  override fun writeFrom(source: UnifiedFile, control: FileCopyControl?) = access { delegate.writeFrom(source, control) }
  override fun removeFile(idempotent: Boolean) = access { delegate.removeFile(idempotent) }
  override fun removeDirectory(idempotent: Boolean) = access { delegate.removeDirectory(idempotent) }
  override fun list(): List<ChildEntry> = list(null)
  override fun list(control: FileReadControl?): List<ChildEntry> = access {
    delegate.list(control).map { it.copy(file = AccessLeasedFile(it.file, grantUri)) }
  }
  override fun listInfo(): List<EntryInfo> = listInfo(null)
  override fun listInfo(control: FileReadControl?): List<EntryInfo> = access { delegate.listInfo(control) }
  override fun openHandle(mode: FileOpenMode): FileHandleBackend = retained { delegate.openHandle(mode) }
  override fun openSequentialRead(): FileHandleBackend = retained { delegate.openSequentialRead() }
  override fun copyTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: FileCopyControl?) = access {
    try {
      delegate.copyTo((destination as? AccessLeasedFile)?.delegate ?: destination, isDirectory, overwrite, control)
    } finally { NativeLifetime.keepAlive(destination) }
  }
  override fun moveTo(destination: UnifiedFile, isDirectory: Boolean, overwrite: Boolean, control: MoveControl) = access {
    try {
      delegate.moveTo((destination as? AccessLeasedFile)?.delegate ?: destination, isDirectory, overwrite, control)
    } finally { NativeLifetime.keepAlive(destination) }
  }
}
