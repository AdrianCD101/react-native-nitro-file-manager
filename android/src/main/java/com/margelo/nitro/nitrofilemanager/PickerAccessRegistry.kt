package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import android.util.Log
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.atomic.AtomicInteger

/** Serial durable owner. The singleton is process-scoped; loading disk never resets live leases. */
internal object PickerAccessRegistry {
  private val mutex = Mutex()
  private var storage: PickerRegistrationStore? = null
  private val recoveryRequests = AtomicInteger(0)
  /** The latest recovery pass; it repeats while requests arrive, so it covers them all. */
  @Volatile private var recovery: Job? = null

  private fun store(): PickerRegistrationStore {
    storage?.let {
      it.ensureDurable()
      return it
    }
    val store = PickerRegistrationStore(ApplicationContext.application())
    storage = store
    return store
  }

  suspend fun persist(target: FileSystemRelocationTarget?): String = mutex.withLock {
    if (target == null) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "persist expects a File or Directory from this library")
    try {
      val resolver = ApplicationContext.application().contentResolver
      val store = store()
      val grants = PickerGrantManager(store, resolver)
      grants.recover()
      val uri = Uri.parse(target.file.uri)
      PickerEntryValidation.requireExists(target.file, target.isDirectory, resolver)
      val access = if (uri.scheme == "content") grants.acquire(uri) else null
      val savedFile = if (access != null && access.entryUri != uri) {
        UnifiedFileResolver.resolve(access.entryUri.toString(), target.isDirectory)
      } else target.file
      val id = PickerToken.createId()
      try {
        // A bare document URI can be readable using a temporary grant while only
        // its tree-document spelling is durable. Validate and save that spelling,
        // leaving the caller's entry identity and metadata untouched.
        PickerEntryValidation.requireExists(savedFile, target.isDirectory, resolver)
        val entry = PersistedEntry(savedFile.uri, target.isDirectory, access?.grantUri?.toString(), target.file.basename)
        store.commit(store.state.copy(entries = store.state.entries + (id to entry)))
      } catch (error: Throwable) {
        rollback(store, id, error)
        throw error
      } finally { NativeLifetime.keepAlive(savedFile) }
      return@withLock PickerToken.encode(id)
    } finally { NativeLifetime.keepAlive(target.file) }
  }

  /** A failure after rename but before the directory durability barrier can leave the
   * new record readable. Invalidate it while retaining its grant obligation; never
   * replace the registration error with a rollback failure. */
  private fun rollback(store: PickerRegistrationStore, id: String, error: Throwable) {
    if (!store.state.entries.containsKey(id)) return
    try {
      store.commit(store.state.copy(entries = store.state.entries - id))
    } catch (rollback: Throwable) {
      error.addSuppressed(rollback)
    }
  }

  suspend fun restore(token: String): HybridFileSystemEntrySpec {
    val id = PickerToken.decode(token)
    return mutex.withLock {
      val store = store()
      val resolver = ApplicationContext.application().contentResolver
      val grants = PickerGrantManager(store, resolver)
      grants.recover()
      val entry = store.state.entries[id] ?: throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "No saved picker registration exists for this token")
      entry.grant?.let { grants.verify(it, Uri.parse(entry.uri)) }
      val file = UnifiedFileResolver.resolve(entry.uri, entry.isDirectory)
      // A failed restore never mutates or invalidates the saved registration.
      PickerEntryValidation.requireExists(file, entry.isDirectory, resolver)
      return@withLock if (entry.isDirectory) HybridDirectory(file) else HybridFile(file)
    }
  }

  suspend fun forget(token: String) {
    val id = PickerToken.decode(token)
    mutex.withLock {
      val store = store()
      if (store.state.entries.containsKey(id)) {
        // The grant record stays durable even after this registration is invalidated.
        store.commit(store.state.copy(entries = store.state.entries - id))
      }
      PickerGrantManager(store, ApplicationContext.application().contentResolver).recover()
    }
  }

  /** Stored descriptions only: no grant verification or provider document queries. */
  suspend fun listRegistrations(): Array<PickerRegistration> = mutex.withLock {
    store().state.entries.toSortedMap().map { (id, entry) ->
      PickerRegistration(PickerToken.encode(id), entry.basename, entry.isDirectory)
    }.toTypedArray()
  }

  /**
   * Token ids of the committed registrations (test seam). Waits first for the recovery
   * pass already scheduled, so a grant release that a dropped holder triggered before
   * this call (dispose, handle close) is counted by the time it returns. That is the
   * ordering barrier the final-release Harness relies on; `forget` releases inline.
   */
  suspend fun tokens(): Array<String> {
    recovery?.join()
    return mutex.withLock {
      store().state.entries.keys.map(PickerToken::encode).sorted().toTypedArray()
    }
  }

  /** Coalesces bursts of requests (startup, many leases collected at once) into one
   * recovery pass, and repeats the pass while requests arrived during the last one. */
  fun scheduleRecovery() {
    if (recoveryRequests.getAndIncrement() != 0) return
    // Publish the pass before it can run, so a later pass never overwrites a newer one.
    val pass = PickerDispatcher.io.launch(start = CoroutineStart.LAZY) {
      do {
        val seen = recoveryRequests.get()
        recoverQuietly()
      } while (recoveryRequests.addAndGet(-seen) != 0)
    }
    recovery = pass
    pass.start()
  }

  private suspend fun recoverQuietly() {
    try {
      mutex.withLock {
        PickerGrantManager(store(), ApplicationContext.application().contentResolver).recover()
      }
    } catch (error: Throwable) {
      Log.w("NitroFileManager", "Picker registration recovery will be retried", error)
    }
  }
}
