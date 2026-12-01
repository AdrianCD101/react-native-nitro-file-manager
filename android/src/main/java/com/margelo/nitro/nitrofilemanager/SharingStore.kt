package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.Closeable
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/** Worker-only disk operations. Session and open provider descriptors pin batches.
 * "armed" survives a crash between handoff and writing the exact expiry. Records are
 * replaced by rename, so a concurrent reader (the sweep, the inspector) sees the old
 * or the new value and never discards a write in progress, unlike `AtomicFile`. */
internal class SharingStore private constructor(val directory: File, private val sourcePins: List<String>) : Closeable {
  private val closed = AtomicBoolean(false)

  /** The batch directory name, a UUID. */
  val id: String get() = directory.name

  fun destination(name: String, index: Int, mime: String): File {
    val item = File(directory, index.toString())
    if (!item.mkdir()) throw IOException("Could not create share attachment directory")
    write(File(directory, ".mime-$index"), mime)
    return File(item, name)
  }

  fun arm() { write(File(directory, MARKER), "armed") }
  fun presented(at: Long) { write(File(directory, MARKER), (at + LIFETIME_MS).toString()) }
  fun discard() = SharingFaultSeams.cleanup { removeBatch() }

  private fun removeBatch() {
    try { remove(directory) } catch (error: Throwable) {
      var failure = FileSystemException.convert(error)
      try { write(File(directory, MARKER), "preparing") } catch (recordError: Throwable) {
        failure = FileSystemException(failure.code, "${failure.detail}; record cleanup retry: ${FileSystemException.convert(recordError)}", failure)
      }
      throw failure
    }
  }

  override fun close() {
    if (!closed.compareAndSet(false, true)) return
    sourcePins.forEach { SharingCachePins.release(it) }
    SharingCachePins.release(directory.path)
  }

  companion object {
    const val DIRECTORY = "nfm-sharing-v1"
    /** A batch directory name; anything else under the root is not ours to touch. */
    val BATCH_ID = Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
    const val MARKER = ".lease"
    const val LIFETIME_MS = 24 * 60 * 60 * 1000L

    fun create(sources: List<SharingSource>, operation: HybridSharingOperation): SharingStore {
      val root = root()
      val pins = sources.mapNotNull { batchPin(root, it) }
      val directory = File(root, UUID.randomUUID().toString())
      val store = SharingStore(directory, pins)
      SharingCachePins.retain(directory.path)
      val acquired = mutableListOf<String>()
      try {
        pins.forEach { SharingCachePins.retain(it); acquired.add(it) }
        sweep(root, System.currentTimeMillis(), operation::requireRunning)
        operation.requireRunning()
        if (!directory.mkdir()) throw IOException("Could not create share storage")
        write(File(directory, MARKER), "preparing")
        return store
      } catch (error: Throwable) {
        // Reserve the original failure before potentially slow cleanup.
        operation.fail(error) { store.discard() }
        acquired.forEach { SharingCachePins.release(it) }
        SharingCachePins.release(directory.path)
        throw error
      }
    }

    /** The batch directory a source lives in, if any, so a sweep cannot delete it mid-copy. */
    private fun batchPin(root: File, source: SharingSource): String? {
      val uri = Uri.parse(source.backend.uri)
      if (isStagedAttachment(uri)) return File(root, uri.pathSegments[1]).path
      if (!source.backend.uri.startsWith("file://")) return null
      val canonical = File(uri.path ?: return null).canonicalPath
      val relative = canonical.removePrefix(root.path + File.separator)
      if (relative == canonical) return null
      return File(root, relative.substringBefore('/')).path
    }

    private fun isStagedAttachment(uri: Uri): Boolean {
      if (uri.scheme != "content") return false
      if (uri.authority != SharingFileProvider.authority(ApplicationContext.application())) return false
      val parts = uri.pathSegments
      return parts.size == 4 && parts[0] == "sharing" && parts[1].matches(BATCH_ID)
    }

    fun root(): File {
      val cache = ApplicationContext.application().cacheDir.canonicalFile
      val root = File(cache, DIRECTORY)
      if (!root.exists() && !root.mkdir()) throw IOException("Could not create share cache")
      requireDirectory(root)
      if (root.canonicalFile != root) throw IOException("Share cache must not be a symbolic link")
      return root
    }

    /** [now] is the retention clock in epoch milliseconds. Shares pass the wall
     * clock; only `SharingTestHooks.sweep` injects another value. */
    fun sweep(root: File, now: Long, requireRunning: () -> Unit) {
      SharingFaultSeams.sweepWillStart()
      val entries = root.listFiles() ?: throw IOException("Could not list share cache")
      for (entry in entries) {
        requireRunning()
        if (isSweepCandidate(entry)) sweepEntry(entry, now)
      }
    }

    private fun isSweepCandidate(entry: File): Boolean =
      entry.name.matches(BATCH_ID) && !SharingCachePins.contains(entry.path)

    /** False when the entry vanished between listing and inspection. */
    private fun isLiveDirectory(entry: File): Boolean {
      try {
        requireDirectory(entry)
        return true
      } catch (error: android.system.ErrnoException) {
        if (error.errno == OsConstants.ENOENT) return false
        throw error
      }
    }

    private fun sweepEntry(entry: File, now: Long) {
      if (!isLiveDirectory(entry)) return
      when (val state = readRecord(entry)) {
        null, "preparing" -> removeEligible(entry)
        "armed" -> write(File(entry, MARKER), (now + LIFETIME_MS).toString())
        else -> {
          val expires = state.toLongOrNull() ?: throw IOException("Invalid share-cache retention record")
          if (expires <= now) removeEligible(entry)
        }
      }
    }

    /** The batch's persisted record, or null when it has none (or the batch vanished). */
    fun readRecord(batch: File): String? =
      try { File(batch, MARKER).readText(Charsets.UTF_8) } catch (_: FileNotFoundException) { null }

    private fun removeEligible(entry: File) {
      if (!SharingCachePins.beginRemoval(entry.path)) return
      try { remove(entry) } finally { SharingCachePins.endRemoval(entry.path) }
    }

    /** Replaces [file] atomically through a private temporary file and a rename. */
    fun write(file: File, value: String) {
      val pending = File(file.parentFile, "${file.name}.tmp-${UUID.randomUUID()}")
      try {
        FileOutputStream(pending).use { output ->
          output.write(value.toByteArray(Charsets.UTF_8))
          output.fd.sync()
        }
        Os.rename(pending.path, file.path)
      } catch (error: Throwable) {
        try { Os.remove(pending.path) } catch (cleanup: ErrnoException) {
          if (cleanup.errno != OsConstants.ENOENT) error.addSuppressed(cleanup)
        }
        throw error
      }
    }

    private fun requireDirectory(file: File) {
      val info = Os.lstat(file.path)
      if (!OsConstants.S_ISDIR(info.st_mode)) throw IOException("Invalid share-cache directory")
    }

    private fun remove(file: File) {
      // lstat never follows a replaced cache symlink; recursion stays in owned directories.
      val info = try { Os.lstat(file.path) } catch (error: android.system.ErrnoException) {
        if (error.errno == OsConstants.ENOENT) return
        throw error
      }
      if (OsConstants.S_ISDIR(info.st_mode)) {
        val children = file.listFiles() ?: throw IOException("Could not list share-cache entry")
        children.forEach { remove(it) }
        Os.remove(file.path)
      } else { Os.remove(file.path) }
    }
  }
}
