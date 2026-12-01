package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal object OpenRequest {
  fun start(file: HybridFileSpec, lifetime: SharingRuntimeLifetime): Promise<ShareResult> {
    val native = file as? HybridFile
      ?: return Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a file created by this library"))
    val operation = HybridSharingOperation(lifetime)
    val promise = try {
      lifetime.track(operation)
      operation.bind()
    } catch (error: Throwable) { return Promise.rejected(FileSystemException.convert(error)) }
    val source = try { native.backend } catch (error: Throwable) {
      operation.fail(error) {}
      return promise
    }
    val releaseSource = { (source as? AccessLeasedFile)?.release() }
    // Main owns the gate and presentation; only the provider preflight hops to I/O.
    SharingDispatcher.main.launch {
      var presented = false
      try {
        operation.requireRunning()
        FileSystemPresentationGate.acquire(operation)
        SharingPresentationHost.require()
        val intent = withContext(Dispatchers.IO) {
          operation.requireRunning()
          OpenIntent.create(source)
        }
        // Keep the separate source holder through the originating Activity, then release it.
        val session = SharingSession(operation, source) { releaseSource() }
        session.present(intent)
        presented = true
        session.saved(null)
      } catch (error: Throwable) {
        withContext(Dispatchers.IO) { operation.fail(error) { if (!presented) releaseSource() } }
      }
    }
    return promise
  }
}
