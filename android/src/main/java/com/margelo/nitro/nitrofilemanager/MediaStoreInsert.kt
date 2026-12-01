package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.io.OutputStream

/**
 * One worker-owned insert. The pending row is validated through its own descriptor before it is
 * revealed, so the source only needs a sequential read (pipe-served providers save like any
 * other). A failed copy or validation never reveals its row.
 */
internal object MediaStoreInsert {
  @RequiresApi(Build.VERSION_CODES.Q)
  fun insert(
    source: UnifiedFile,
    collection: Uri,
    displayName: String,
    mime: String,
    relativePath: String? = null,
    validateMedia: Boolean = false,
    gate: MediaStoreInsertGate,
  ): String {
    val resolver = ApplicationContext.application().contentResolver
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
      put(MediaStore.MediaColumns.MIME_TYPE, mime.lowercase(java.util.Locale.ROOT))
      relativePath?.let { put(MediaStore.MediaColumns.RELATIVE_PATH, it) }
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val destination = resolver.insert(collection, values)
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "MediaStore did not create a destination")
    try {
      val output = resolver.openOutputStream(destination, "w")
        ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "MediaStore did not open the destination")
      output.use { stream -> copy(source, stream, gate) }
      // Validate what MediaStore actually holds, through the row's own seekable descriptor; a
      // failure here takes the shared cleanup path below and deletes the pending row.
      if (validateMedia) {
        val pending = resolver.openFileDescriptor(destination, "r")
          ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "MediaStore did not reopen the pending media")
        pending.use { MediaValidation.requireDecodable(it.fileDescriptor, mime) }
      }
      val reveal = {
        val revealed = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
        if (resolver.update(destination, revealed, null, null) != 1) {
          throw FileSystemException(FileSystemErrorCode.IO_ERROR, "MediaStore did not reveal the saved file")
        }
        Unit
      }
      gate.commit(reveal)
      return destination.toString()
    } catch (error: Throwable) {
      removeFailedInsert(resolver, destination, error)
      throw error
    }
  }

  private fun copy(source: UnifiedFile, stream: OutputStream, gate: MediaStoreInsertGate) {
    val buffer = ByteArray(64 * 1024)
    source.forEachChunk { chunk ->
      val bytes = chunk.duplicate()
      while (bytes.hasRemaining()) {
        val count = minOf(bytes.remaining(), buffer.size)
        bytes.get(buffer, 0, count)
        stream.write(buffer, 0, count)
        gate.afterChunk()
      }
    }
  }

  private fun removeFailedInsert(resolver: ContentResolver, destination: Uri, error: Throwable) {
    // Keep the copy/reveal failure primary, retaining cleanup diagnostics as suppressed errors.
    try {
      if (resolver.delete(destination, null, null) != 1) {
        error.addSuppressed(IllegalStateException("MediaStore did not remove the failed insert: $destination"))
      }
    } catch (cleanup: Throwable) {
      error.addSuppressed(cleanup)
    }
  }
}
